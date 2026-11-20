import { network } from "hardhat";
import { parseUnits, transactionType } from "viem";

const { viem } = await network.create();

const factoryAddress = "0x3c4a455dc20ce0AD6397E2c857DDAAc36DFe2f61";

const TokenFactory = await viem.getContractAt(
    "TokenFactory",
    factoryAddress,
);

const publicClient = await viem.getPublicClient();

const transactionHash = await TokenFactory.write.createToken([
    "Test Token",
    "TST",
    parseUnits("1000", 18),
]);

console.log("Transaction Hash:", transactionHash);

const receipt = await publicClient.waitForTransactionReceipt({
    hash: transactionHash,
});

console.log("Transaction Status:", receipt.status);