// E2E test harness: connect to a local PPN (product-preview-net), deploy the
// registry, hand back endpoints.
//
// The suite runs against a full local Polkadot product environment — relay,
// Asset Hub (2s blocks), Bulletin, IPFS gateway — instead of a single dev
// node, so tests can cover the real cross-chain flow: registry state on
// Asset Hub, metadata on Bulletin, content served by the IPFS gateway.
//
// Requires a running PPN (@parity/ppn — Node 24+, prebuilt binaries; the
// first start downloads ~500 MB, later starts are up in about a minute):
//
//   npm install -g @parity/ppn
//   ppn start               # persistent local network
//   ppn start --ephemeral   # throwaway network (what CI uses)
//   ppn kill                # stop it
//
// PPN serves Asset Hub on :10020, Bulletin on :10030, and the IPFS gateway
// on :8080 — matching @parity/cdm-env's `local` preset. Override with
// E2E_ASSETHUB_URL / E2E_BULLETIN_URL / E2E_IPFS_GATEWAY_URL.
//
// The registry deploy is idempotent (CREATE3 — the address is a pure
// function of the dev signer and the salts), so the suite works against
// both a fresh ephemeral network and a long-running local one; tests use
// per-run unique names and baseline-relative counts accordingly.

import { execFile } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { promisify } from "node:util";
import { fileURLToPath } from "node:url";
import { AccountId, type HexString, type TxEvent, type TxInBestBlock } from "polkadot-api";
import { formatDispatchError } from "@parity/product-sdk-tx";
import { ALICE_SS58, GAS_LIMIT, STORAGE_DEPOSIT_LIMIT } from "@parity/cdm-utils";

// Deploy via `bun run src/lib/scripts/deploy-registry.ts` rather than
// invoking `ContractDeployer` programmatically: the deploy dry-run behaves
// differently under Node than under Bun — Node reports
// `Module(Revive(StackUnderflow))` for the exact same code path that
// succeeds under Bun. Until the divergence is rooted out (likely papi's
// encoding of the upload payload), the script is the canonical deploy path.

const execFileAsync = promisify(execFile);

const __dirname = dirname(fileURLToPath(import.meta.url));
// src/lib/contracts/tests/e2e -> repo root is 5 levels up
const ROOT_DIR = resolve(__dirname, "../../../../..");
// What `pnpm build:registry` writes. Keep these aligned with
// `registryArtifacts` in `registry-deploy.ts`.
const REGISTRY_ARTIFACTS = [
    "src/contract/solidity/out/Registry.sol/Registry.json",
    "src/contract/solidity/out/Resolver.sol/Resolver.json",
].map((path) => resolve(ROOT_DIR, path));

/** The shared-counter template's counter blob — a real, callable implementation
 * contract for per-name proxy e2e (its own Cargo workspace, own target dir). */
export const COUNTER_PVM = resolve(
    ROOT_DIR,
    "src/templates/shared-counter/target/release/counter.polkavm",
);
export const COUNTER_ABI_JSON = resolve(
    ROOT_DIR,
    "src/templates/shared-counter/target/release/counter.abi.json",
);
/** The template counter's 0.1.0 initialization blob, built through `buildRustInitialization`. */
export const TEMPLATE_DIR = resolve(ROOT_DIR, "src/templates/shared-counter");
export const COUNTER_INIT_PVM = resolve(TEMPLATE_DIR, "target/release/counter-init-0-1-0.polkavm");

/** Fixture crates (tests/e2e/fixtures/*) build into the repo's target dir so
 * they share the registry's build cache. */
const FIXTURES_RELEASE = resolve(ROOT_DIR, "target/release");
/** The initializations fixture: one implementation + three initialization
 * blobs over one shared storage. */
export const FIXTURE_COUNTER_PVM = resolve(FIXTURES_RELEASE, "counter-fix.polkavm");
export const FIXTURE_INIT_SET_OWNER_PVM = resolve(
    FIXTURES_RELEASE,
    "counter-fix-init-set-owner.polkavm",
);
export const FIXTURE_INIT_TRANSFORM_PVM = resolve(
    FIXTURES_RELEASE,
    "counter-fix-init-transform.polkavm",
);
export const FIXTURE_INIT_REVERT_PVM = resolve(FIXTURES_RELEASE, "counter-fix-init-revert.polkavm");
/** The resolver fixture: a resolver that answers every call with a marker. */
export const FIXTURE_RESOLVER_PVM = resolve(FIXTURES_RELEASE, "resolver-fix.polkavm");

async function ensureFixtureBuilt(crateDir: string, blobs: string[]): Promise<void> {
    if (blobs.every((blob) => existsSync(blob))) return;
    await execFileAsync(
        "cargo",
        [
            "pvm-contract",
            "build",
            "--manifest-path",
            resolve(__dirname, "fixtures", crateDir, "Cargo.toml"),
            "--output-dir",
            resolve(ROOT_DIR, "target"),
        ],
        { cwd: ROOT_DIR, maxBuffer: 16 * 1024 * 1024 },
    );
    for (const blob of blobs) {
        if (!existsSync(blob)) {
            throw new Error(`Fixture blob not produced at ${blob}`);
        }
    }
}

/** Build the initializations fixture blobs if missing. */
export function ensureInitFixturesBuilt(): Promise<void> {
    return ensureFixtureBuilt("initializations", [
        FIXTURE_COUNTER_PVM,
        FIXTURE_INIT_SET_OWNER_PVM,
        FIXTURE_INIT_TRANSFORM_PVM,
        FIXTURE_INIT_REVERT_PVM,
    ]);
}

/** Build the resolver fixture blob if missing. */
export function ensureResolverFixtureBuilt(): Promise<void> {
    return ensureFixtureBuilt("resolver", [FIXTURE_RESOLVER_PVM]);
}

export interface PpnHandle {
    /** Asset Hub WebSocket endpoint (registry lives here). */
    wsUrl: string;
    /** Bulletin chain WebSocket endpoint (metadata storage). */
    bulletinUrl: string;
    /** IPFS gateway base URL, `/ipfs`-suffixed (serves Bulletin content). */
    ipfsGatewayUrl: string;
}

async function pollRpcReady(url: string, timeoutMs = 60_000): Promise<void> {
    const httpUrl = url.replace(/^ws/, "http");
    const start = Date.now();
    while (Date.now() - start < timeoutMs) {
        try {
            const res = await fetch(httpUrl, {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                    jsonrpc: "2.0",
                    id: 1,
                    method: "system_chain",
                    params: [],
                }),
                signal: AbortSignal.timeout(2000),
            });
            if (res.ok) {
                const json = (await res.json()) as { result?: string };
                if (typeof json.result === "string") return;
            }
        } catch {
            // not ready
        }
        await new Promise((r) => setTimeout(r, 500));
    }
    throw new Error(
        `No chain RPC answering at ${url}. Is PPN running?\n` +
            `  npm install -g @parity/ppn && ppn start ` +
            `(or \`ppn start --ephemeral\` for a throwaway network).`,
    );
}

/** Verify the local PPN endpoints are up and return them. */
export async function connectPpn(): Promise<PpnHandle> {
    const handle: PpnHandle = {
        wsUrl: process.env.E2E_ASSETHUB_URL ?? "ws://127.0.0.1:10020",
        bulletinUrl: process.env.E2E_BULLETIN_URL ?? "ws://127.0.0.1:10030",
        ipfsGatewayUrl: process.env.E2E_IPFS_GATEWAY_URL ?? "http://127.0.0.1:8080/ipfs",
    };
    await pollRpcReady(handle.wsUrl);
    await pollRpcReady(handle.bulletinUrl);
    return handle;
}

async function ensureRegistryBuilt(): Promise<void> {
    if (REGISTRY_ARTIFACTS.every((path) => existsSync(path))) return;
    await execFileAsync("pnpm", ["build:registry"], {
        cwd: ROOT_DIR,
        maxBuffer: 16 * 1024 * 1024,
    });
    for (const path of REGISTRY_ARTIFACTS) {
        if (!existsSync(path)) {
            throw new Error(`Registry artifact not produced at ${path} after pnpm build:registry`);
        }
    }
}

/** Build the shared-counter template blobs if missing (`pnpm build:template`),
 * plus its 0.1.0 initialization through the manifest-free shim path. */
export async function ensureTemplateBuilt(): Promise<void> {
    if (!existsSync(COUNTER_PVM) || !existsSync(COUNTER_ABI_JSON)) {
        await execFileAsync("pnpm", ["build:template"], {
            cwd: ROOT_DIR,
            maxBuffer: 16 * 1024 * 1024,
        });
        if (!existsSync(COUNTER_PVM)) {
            throw new Error(`Counter .polkavm not produced at ${COUNTER_PVM}`);
        }
    }
    if (!existsSync(COUNTER_INIT_PVM)) {
        const { buildRustInitialization } = await import("@parity/cdm-builder");
        await buildRustInitialization(TEMPLATE_DIR, "counter", {
            version: "0.1.0",
            sourcePath: resolve(TEMPLATE_DIR, "contracts/counter/initializations/0.1.0.rs"),
        });
    }
}

/** How long a transaction may stay unincluded before it is sent again, and how
 * many copies go out in total. Inclusion normally takes one or two 2s blocks. */
const RESUBMIT_AFTER_MS = 20_000;
const MAX_SUBMISSIONS = 3;

/**
 * Submit `tx` and resolve once it is in a best block. PPN's Asset Hub collator
 * re-authors its last three blocks at every relay session change, once a
 * minute, and a transaction sent in that window can leave the pool without the
 * client hearing about it. A transaction still unincluded after
 * RESUBMIT_AFTER_MS is signed and sent again under the same nonce, so at most
 * one copy can execute.
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
async function submitInBestBlock(api: any, tx: any, signer: any): Promise<TxInBestBlock> {
    const nonce: number = await api.apis.AccountNonceApi.account_nonce(
        AccountId().dec(signer.publicKey),
        { at: "best" },
    );
    return new Promise((resolve, reject) => {
        const copies: { unsubscribe(): void }[] = [];
        let watching = 0;
        let retry: ReturnType<typeof setTimeout> | undefined;
        const settle = (finish: () => void) => {
            clearTimeout(retry);
            for (const copy of copies) copy.unsubscribe();
            finish();
        };
        const send = () => {
            watching++;
            copies.push(
                tx.createSubmitAndWatch(signer, { nonce }).subscribe({
                    next: (event: TxEvent) => {
                        if (event.type === "inBestBlock") settle(() => resolve(event));
                    },
                    // A copy turns invalid once another one is included, so
                    // only the last copy standing decides the outcome.
                    error: (err: unknown) => {
                        if (--watching === 0) settle(() => reject(err));
                    },
                }),
            );
            retry = setTimeout(() => {
                if (copies.length === MAX_SUBMISSIONS) {
                    const reason = `nonce ${nonce} not included after ${MAX_SUBMISSIONS} submissions`;
                    settle(() => reject(new Error(reason)));
                    return;
                }
                console.warn(`[e2e] nonce ${nonce} not included yet, sending it again`);
                send();
            }, RESUBMIT_AFTER_MS);
        };
        send();
    });
}

/**
 * Deploy a blob with fixed, generous limits — deliberately NO dry-run: the
 * `ReviveApi.instantiate` dry-run diverges under Node (see the module note),
 * while plain transaction submission behaves. No salt → the pallet's default
 * (CREATE1-style) scheme, so repeated deploys of the same bytes get distinct
 * addresses without salt bookkeeping. The address comes from the
 * `Revive.Instantiated` event.
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export async function deployBlob(api: any, signer: any, pvmPath: string): Promise<HexString> {
    const code = new Uint8Array(readFileSync(pvmPath));
    const tx = api.tx.Revive.instantiate_with_code({
        value: 0n,
        weight_limit: { ref_time: GAS_LIMIT.refTime, proof_size: GAS_LIMIT.proofSize },
        storage_deposit_limit: STORAGE_DEPOSIT_LIMIT,
        code,
        data: new Uint8Array(0),
        salt: undefined,
    });
    const included = await submitInBestBlock(api, tx, signer);
    if (!included.ok) {
        throw new Error(`deployBlob(${pvmPath}) failed: ${formatDispatchError(included)}`);
    }
    const instantiated = api.event.Revive.Instantiated.filter(included.events);
    if (instantiated.length === 0) {
        throw new Error(`deployBlob(${pvmPath}): no Instantiated event`);
    }
    return instantiated[0].payload.contract as HexString;
}

/** Plain hex → bytes, matching product-sdk's own calldata handling. */
export function hexBytes(hex: string): Uint8Array {
    const stripped = hex.startsWith("0x") ? hex.slice(2) : hex;
    const out = new Uint8Array(stripped.length / 2);
    for (let i = 0; i < out.length; i++) {
        out[i] = Number.parseInt(stripped.slice(i * 2, i * 2 + 2), 16);
    }
    return out;
}

/** Dry-run a raw contract call (versioned/meta wire formats have no ABI).
 * Argument types mirror product-sdk's own `dryRunCall` exactly — a hex
 * string `dest` and `Uint8Array` calldata — which is the combination PPN's
 * runtime metadata encodes without an `Incompatible runtime entry` error.
 * `refTime` and `proofSize` are the two weight dimensions the dry-run consumed. */
export async function dryRunCall(
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    api: any,
    dest: string,
    input: string,
    origin: string = ALICE_SS58,
): Promise<{
    success: boolean;
    reverted: boolean;
    data: string;
    refTime: bigint;
    proofSize: bigint;
}> {
    const r = await api.apis.ReviveApi.call(
        origin,
        dest,
        0n,
        undefined,
        undefined,
        hexBytes(input),
        { at: "best" },
    );
    const refTime = BigInt(r.weight_consumed?.ref_time ?? 0);
    const proofSize = BigInt(r.weight_consumed?.proof_size ?? 0);
    if (!r.result.success) {
        return { success: false, reverted: false, data: "0x", refTime, proofSize };
    }
    const flags = Number(r.result.value.flags);
    const raw = r.result.value.data;
    const data =
        typeof raw === "string"
            ? raw
            : raw instanceof Uint8Array
              ? `0x${Array.from(raw)
                    .map((b: number) => b.toString(16).padStart(2, "0"))
                    .join("")}`
              : raw.asHex();
    return {
        success: true,
        reverted: (flags & 1) === 1,
        data: String(data).toLowerCase(),
        refTime,
        proofSize,
    };
}

/** Submit a raw contract call as a transaction (fixed generous limits). */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export async function rawCallTx(api: any, signer: any, dest: string, input: string): Promise<void> {
    const tx = api.tx.Revive.call({
        dest,
        value: 0n,
        weight_limit: { ref_time: GAS_LIMIT.refTime, proof_size: GAS_LIMIT.proofSize },
        storage_deposit_limit: STORAGE_DEPOSIT_LIMIT,
        data: hexBytes(input),
    });
    const included = await submitInBestBlock(api, tx, signer);
    if (!included.ok) {
        throw new Error(`rawCallTx failed: ${formatDispatchError(included)}`);
    }
}

// PPN's boot submits //Alice sudo calls on Asset Hub; a deploy racing one is
// rejected with `Invalid.Stale`. The script is idempotent, so it is run again.
async function runDeployScript(wsUrl: string, attempts = 3): Promise<string> {
    for (let attempt = 1; ; attempt++) {
        try {
            const { stdout } = await execFileAsync(
                "bun",
                ["run", "src/lib/scripts/deploy-registry.ts", "--assethub-url", wsUrl],
                { cwd: ROOT_DIR, maxBuffer: 16 * 1024 * 1024 },
            );
            return stdout;
        } catch (err) {
            const stderr = (err as { stderr?: string }).stderr ?? "";
            if (attempt >= attempts || !stderr.includes("Invalid.Stale")) throw err;
            await new Promise((r) => setTimeout(r, 5000));
        }
    }
}

export interface DeployedRegistry {
    /** The stable registry address — the EIP-1967 proxy, CREATE3-derived. */
    address: HexString;
    /** The implementation the proxy delegates to. */
    implAddress: HexString;
    /** The CREATE3 factory the proxy was deployed through. */
    factoryAddress: HexString;
    /** The resolver proxy every per-name shim asks, CREATE3-derived. */
    resolverAddress: HexString;
}

/**
 * Build the registry artifacts (if needed) and deploy them against `wsUrl` —
 * CREATE3 factory bootstrap first (frozen artifacts), then the shim factory
 * and the implementation (plain CREATE2), the registry proxy THROUGH the
 * CREATE3 factory, then the resolver pair. Idempotent: on a network that already has
 * the registry it verifies and returns the existing addresses.
 *
 * Spawns `bun run src/lib/scripts/deploy-registry.ts`. See the import-site
 * note above for why we don't invoke `ContractDeployer` directly under Node.
 */
export async function deployRegistry(wsUrl: string): Promise<DeployedRegistry> {
    await ensureRegistryBuilt();
    const stdout = await runDeployScript(wsUrl);
    const printed = (key: string): HexString => {
        const match = stdout.match(new RegExp(`^${key}=(0x[a-fA-F0-9]+)`, "m"));
        if (!match) {
            throw new Error(`Could not parse ${key} from deploy-registry.ts output:\n${stdout}`);
        }
        return match[1] as HexString;
    };
    return {
        address: printed("CONTRACTS_REGISTRY_ADDR"),
        implAddress: printed("CONTRACTS_REGISTRY_IMPL_ADDR"),
        factoryAddress: printed("CREATE3_FACTORY_ADDR"),
        resolverAddress: printed("CDM_RESOLVER_ADDR"),
    };
}
