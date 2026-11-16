import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { network } from "hardhat";
import { parseUnits } from "viem";

describe("ProjectToken", function () {
  it("이름, 심볼, 발행량, 최초 보유자를 확인한다", async function () {
    const { viem } = await network.create();
    const [owner] = await viem.getWalletClients();

    // Token 1,000개를 최소 단위로 변환
    const supply = parseUnits("1000", 18);

    const token = await viem.deployContract("ProjectToken", [
      "Test Token",
      "TEST",
      supply,
      owner.account.address,
    ]);

    assert.equal(await token.read.name(), "Test Token");
    assert.equal(await token.read.symbol(), "TEST");
    assert.equal(await token.read.totalSupply(), supply);
    assert.equal(
      await token.read.balanceOf([owner.account.address]),
      supply,
    );
  });

  it("다른 주소로 Token을 전송한다", async function () {
    const { viem } = await network.create();
    const [owner, recipient] = await viem.getWalletClients();

    const supply = parseUnits("1000", 18);
    const amount = parseUnits("100", 18);

    const token = await viem.deployContract("ProjectToken", [
      "Test Token",
      "TEST",
      supply,
      owner.account.address,
    ]);

    await token.write.transfer([recipient.account.address, amount]);

    assert.equal(
      await token.read.balanceOf([owner.account.address]),
      supply - amount,
    );
    assert.equal(
      await token.read.balanceOf([recipient.account.address]),
      amount,
    );
    assert.equal(await token.read.totalSupply(), supply);
  });
});