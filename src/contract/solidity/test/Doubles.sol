// SPDX-License-Identifier: Apache-2.0
pragma solidity 0.8.34;

/// Stands in for a per-name shim, which is a PVM contract these tests cannot
/// run: it keeps the last call it received and can be told to revert, on
/// every call or only on those that carry one meta selector.
contract ShimDouble {
    address public immutable RESOLVER;
    bytes public lastCall;
    uint256 public calls;
    bytes private revertData;
    bytes4 private revertSelector;
    bool private reverts;

    constructor(address resolver) {
        RESOLVER = resolver;
    }

    function revertWith(bytes calldata data) external {
        reverts = true;
        revertData = data;
    }

    /// Revert with `data` on calls of the form `[MAGIC][0][selector]...`.
    function revertOn(bytes4 selector, bytes calldata data) external {
        reverts = true;
        revertData = data;
        revertSelector = selector;
    }

    receive() external payable {}

    fallback() external payable {
        bool selected = revertSelector == 0 || (msg.data.length >= 24 && bytes4(msg.data[20:24]) == revertSelector);
        if (reverts && selected) {
            bytes memory data = revertData;
            assembly {
                revert(add(data, 32), mload(data))
            }
        }
        lastCall = msg.data;
        calls += 1;
    }
}

/// Stands in for the PVM shim factory. Delegate-called with exactly
/// `[salt][code hash][one constructor word]`, it creates a `ShimDouble` at an
/// address derived from the caller and returns it as one ABI word.
contract ShimFactoryDouble {
    fallback(bytes calldata input) external returns (bytes memory) {
        require(input.length == 96);
        address resolver = abi.decode(input[64:], (address));
        return abi.encode(address(new ShimDouble{salt: bytes32(input[:32])}(resolver)));
    }
}

/// A shim factory double that fails: with the four bytes it was built with,
/// or with no data when they are zero. They are an immutable because the
/// registry delegate-calls the factory, whose storage is then the registry's.
contract FailingShimFactoryDouble {
    bytes4 private immutable REVERT_DATA;

    constructor(bytes4 revertData) {
        REVERT_DATA = revertData;
    }

    fallback() external {
        bytes4 data = REVERT_DATA;
        if (data == 0) {
            assembly {
                revert(0, 0)
            }
        }
        assembly {
            mstore(0, data)
            revert(0, 4)
        }
    }
}

/// Stands in for a shim whose initialization calls the registry: once told
/// what to send, it answers every call it receives by sending that, and keeps
/// what came back.
contract ReentrantShimDouble {
    address private target;
    bytes private reentry;
    bytes public answer;

    function willSend(address to, bytes calldata data) external {
        target = to;
        reentry = data;
    }

    fallback() external {
        if (target == address(0)) return;
        (, answer) = target.call(reentry);
    }
}

/// A shim factory double whose shims are `ReentrantShimDouble`s.
contract ReentrantShimFactoryDouble {
    fallback(bytes calldata input) external returns (bytes memory) {
        return abi.encode(address(new ReentrantShimDouble{salt: bytes32(input[:32])}()));
    }
}
