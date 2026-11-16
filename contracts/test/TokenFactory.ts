import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { network } from "hardhat";
import { parseUnits, parseEventLogs } from "viem";

describe("TokenFactory", function () {
  it("호출자가 지정한 Token을 만들고 발행량을 지급한다", async function () {
    const { viem } = await network.create();
    const [creator] = await viem.getWalletClients();
    const publicClient = await viem.getPublicClient();

    // 1. Token Factory 배포
    const factory = await viem.deployContract("TokenFactory");

    // 2. Factory에 Token 생성 요청
    const supply = parseUnits("1000", 18);
    const hash = await factory.write.createToken([
      "Band Token",
      "BAND",
      supply,
    ]);

    // 3. 트랜잭션 결과에서 TokenCreated 이벤트 확인
    const receipt = await publicClient.waitForTransactionReceipt({ hash });
    const events = parseEventLogs({
      abi: factory.abi,
      logs: receipt.logs,
      eventName: "TokenCreated",
    });

    assert.equal(events.length, 1);

    const created = events[0].args;

    assert.equal(
      created.creator.toLowerCase(),
      creator.account.address.toLowerCase(),
    );

    // 4. 생성된 Token Contract에 연결
    const token = await viem.getContractAt(
      "ProjectToken",
      created.tokenAddress,
    );

    // 5. Token 정보와 발행량 확인
    assert.equal(await token.read.name(), "Band Token");
    assert.equal(await token.read.symbol(), "BAND");
    assert.equal(await token.read.totalSupply(), supply);
    assert.equal(
      await token.read.balanceOf([creator.account.address]),
      supply,
    );
  });
});