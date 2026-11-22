import { useState } from 'react'
import {
  createPublicClient,
  createWalletClient,
  custom,
  http,
  parseEventLogs,
  parseUnits,
} from 'viem'
import 'viem/window'
import { baseSepolia } from 'viem/chains'

import {
  tokenFactoryAbi,
  tokenFactoryAddress,
} from '../contracts/tokenFactory'

type CreatePageProps = {
  walletAddress: string
}

function CreatePage({ walletAddress }: CreatePageProps) {
  const [tokenName, setTokenName] = useState('')
  const [tokenSymbol, setTokenSymbol] = useState('')
  const [initialSupply, setInitialSupply] = useState('')

  const [isCreating, setIsCreating] = useState(false)
  const [message, setMessage] = useState('')
  const [transactionHash, setTransactionHash] = useState('')
  const [createdTokenAddress, setCreatedTokenAddress] = useState('')

  async function createToken() {
    setMessage('')
    setTransactionHash('')
    setCreatedTokenAddress('')

    const name = tokenName.trim()
    const symbol = tokenSymbol.trim()
    const supply = initialSupply.trim()

    if (!walletAddress) {
      setMessage('먼저 오른쪽 위에서 지갑을 연결해 주세요.')
      return
    }

    if (!name || !symbol) {
      setMessage('토큰 이름과 심볼을 입력해 주세요.')
      return
    }

    // 이번 화면에서는 발행량을 1 이상의 정수로 입력받아.
    if (!/^[0-9]+$/.test(supply) || BigInt(supply) <= 0n) {
      setMessage('초기 발행량을 1 이상의 정수로 입력해 주세요.')
      return
    }

    const provider = window.ethereum

    if (!provider) {
      setMessage('메타마스크를 찾을 수 없어요.')
      return
    }

    setIsCreating(true)

    try {
      // 사용자 입력값 1,000 TST를 18자리 최소 단위로 변환해.
      const amount = parseUnits(supply, 18)
      const maxUint256 = (1n << 256n) - 1n

      if (amount > maxUint256) {
        setMessage('발행량이 너무 커요. 더 작은 값을 입력해 주세요.')
        return
      }

      const walletClient = createWalletClient({
        chain: baseSepolia,
        transport: custom(provider),
      })

      const publicClient = createPublicClient({
        chain: baseSepolia,
        transport: http(),
      })

      // 전송 직전에 네트워크와 계정을 다시 확인해.
      const chainId = await walletClient.getChainId()

      if (chainId !== baseSepolia.id) {
        setMessage('사이트에 연결된 네트워크를 Base Sepolia로 바꿔 주세요.')
        return
      }

      const addresses = await walletClient.getAddresses()
      const account = addresses[0]

      if (!account || account.toLowerCase() !== walletAddress.toLowerCase()) {
        setMessage('지갑 계정이 변경됐어요. 위쪽에서 다시 연결해 주세요.')
        return
      }

      setMessage('트랜잭션을 확인하고 있어요...')

      const { request } = await publicClient.simulateContract({
        account,
        address: tokenFactoryAddress,
        abi: tokenFactoryAbi,
        functionName: 'createToken',
        args: [name, symbol, amount],
      })

      setMessage('메타마스크에서 트랜잭션을 승인해 주세요.')

      const hash = await walletClient.writeContract(request)
      setTransactionHash(hash)
      setMessage('트랜잭션이 전송됐어요. 블록체인 확인을 기다리는 중이에요.')

      const receipt = await publicClient.waitForTransactionReceipt({
        hash,
        timeout: 120_000,
      })

      if (receipt.status !== 'success') {
        setMessage('트랜잭션이 실패했어요. BaseScan에서 확인해 주세요.')
        return
      }

      const factoryLogs = receipt.logs.filter(
        (log) => log.address.toLowerCase() === tokenFactoryAddress.toLowerCase(),
      )

      const events = parseEventLogs({
        abi: tokenFactoryAbi,
        eventName: 'TokenCreated',
        logs: factoryLogs,
      })

      const tokenAddress = events[0]?.args.tokenAddress

      if (tokenAddress) {
        setCreatedTokenAddress(tokenAddress)
        setMessage('토큰이 생성됐어요!')
      } else {
        setMessage(
          '트랜잭션은 성공했지만 토큰 주소를 찾지 못했어요. BaseScan에서 확인해 주세요.',
        )
      }
    } catch (error) {
      console.error(error)
      setMessage(
        '토큰 생성 과정에서 문제가 생겼어요. 트랜잭션이 전송됐다면 BaseScan에서 결과를 먼저 확인해 주세요.',
      )
    } finally {
      setIsCreating(false)
    }
  }

  return (
    <section className="page">
      <span className="badge">CREATE</span>
      <h1>토큰 생성</h1>
      <p className="description">
        Base Sepolia에서 토큰의 기본 정보를 입력해 주세요.
      </p>

      <div className="card form-card">
        <label htmlFor="tokenName">토큰 이름</label>
        <input
          id="tokenName"
          value={tokenName}
          onChange={(event) => setTokenName(event.target.value)}
          placeholder="예: My Token"
        />

        <label htmlFor="tokenSymbol">토큰 심볼</label>
        <input
          id="tokenSymbol"
          value={tokenSymbol}
          onChange={(event) => setTokenSymbol(event.target.value)}
          placeholder="예: MTK"
        />

        <label htmlFor="initialSupply">초기 발행량</label>
        <input
          id="initialSupply"
          type="text"
          inputMode="numeric"
          value={initialSupply}
          onChange={(event) => setInitialSupply(event.target.value)}
          placeholder="예: 1000"
        />

        <button
          className="primary-button"
          type="button"
          onClick={createToken}
          disabled={isCreating}
        >
          {isCreating ? '토큰 생성 중...' : '토큰 생성하기'}
        </button>

        {message && <p>{message}</p>}

        {transactionHash && (
          <p>
            <a
              href={`https://sepolia.basescan.org/tx/${transactionHash}`}
              target="_blank"
              rel="noreferrer"
            >
              BaseScan에서 트랜잭션 확인
            </a>
          </p>
        )}

        {createdTokenAddress && (
          <p>
            생성된 토큰 주소:
            <br />
            <a
              href={`https://sepolia.basescan.org/token/${createdTokenAddress}`}
              target="_blank"
              rel="noreferrer"
            >
              {createdTokenAddress}
            </a>
          </p>
        )}
      </div>
    </section>
  )
}

export default CreatePage