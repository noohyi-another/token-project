import { buildModule } from "@nomicfoundation/hardhat-ignition/modules";

export default buildModule("TokenFactoryModule", (m) => {
    const TokenFactory = m.contract("TokenFactory");

    return { TokenFactory };
});