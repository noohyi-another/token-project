// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {ProjectToken} from "./ProjectToken.sol";

contract TokenFactory {
    event TokenCreated(
        address indexed creator,
        address indexed tokenAddress,
        string name,
        string symbol,
        uint256 initialSupply
    );

    function createToken(
        string memory tokenName,
        string memory tokenSymbol,
        uint256 initialSupply
    ) external returns (address) {
        require(bytes(tokenName).length > 0, "Token name is required");
        require(bytes(tokenSymbol).length > 0, "Token symbol is required");
        require(initialSupply > 0, "Supply must be greater than zero");

        ProjectToken token = new ProjectToken(
            tokenName,
            tokenSymbol,
            initialSupply,
            msg.sender
        );

        emit TokenCreated(
            msg.sender,
            address(token),
            tokenName,
            tokenSymbol,
            initialSupply
        );

        return address(token);
    }
}