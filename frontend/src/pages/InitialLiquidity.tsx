import { useEffect, useState } from 'react'
import {
  createPublicClient,
  createWalletClient,
  custom,
  formatUnits,
  http,
  parseAbi,
  parseUnits,
} from 'viem'
import 'viem/window'
import { baseSepolia } from 'viem/chains'

// Base Sepolia Uniswap V2 Router와 WETH
const routerAddress = '0x1689E7B1F10000AE47eBfE339a4f69dECd19F602'
const wethAddress = '0x4200000000000000000000000000000000000006'
const zeroAddress = '0x0000000000000000000000000000000000000000'

const routerAbi = parseAbi([
  'function factory() view returns (address)',
  'function addLiquidityETH(address token, uint256 amountTokenDesired, uint256 amountTokenMin, uint256 amountETHMin, address to, uint256 deadline) payable returns (uint256 amountToken, uint256 amountETH, uint256 liquidity)',
])

const factoryAbi = parseAbi([
  'function getPair(address tokenA, address tokenB) view returns (address pair)',
])

const pairAbi = parseAbi([
  'function getReserves() view returns (uint112 reserve0, uint112 reserve1, uint32 blockTimestampLast)',
])

const erc20Abi = parseAbi([
  'function balanceOf(address account) view returns (uint256)',
  'function allowance(address owner, address spender) view returns (uint256)',
  'function approve(address spender, uint256 value) returns (bool)',
])

const publicClient = createPublicClient({
  chain: baseSepolia,
  transport: http('https://sepolia.base.org'),
})

type PoolStatus = 'loading' | 'ready' | 'empty' | 'error'

type InitialLiquidityProps = {
  tokenAddress: `0x${string}`
  tokenSymbol: string
  tokenDecimals: number
  walletAddress: string

  // 구매·판매 진행 중 유동성 공급 비활성화
  tradeLoading: boolean
}

// 입력 수량을 최소 단위로 변환
function parsePositiveAmount(
  value: string,
  decimals: number,
): bigint | null {
  const input = value.trim()

  if (!/^(?:\d+(?:\.\d+)?|\.\d+)$/.test(input)) {
    return null
  }

  const decimalPart = input.split('.')[1] ?? ''

  if (decimalPart.length > decimals) {
    return null
  }

  try {
    const normalized = input.startsWith('.') ? `0${input}` : input
    const amount = parseUnits(normalized, decimals)
    const maxUint256 = (1n << 256n) - 1n

    return amount > 0n && amount <= maxUint256 ? amount : null
  } catch {
    return null
  }
}

// Router의 Factory에서 풀 존재 여부와 수량 조회
async function getPoolStatus(
  tokenAddress: `0x${string}`,
): Promise<'ready' | 'empty'> {
  const factoryAddress = await publicClient.readContract({
    address: routerAddress,
    abi: routerAbi,
    functionName: 'factory',
  })

  const pairAddress = await publicClient.readContract({
    address: factoryAddress,
    abi: factoryAbi,
    functionName: 'getPair',
    args: [tokenAddress, wethAddress],
  })

  if (pairAddress.toLowerCase() === zeroAddress) {
    return 'empty'
  }

  const [reserve0, reserve1] = await publicClient.readContract({
    address: pairAddress,
    abi: pairAbi,
    functionName: 'getReserves',
  })

  return reserve0 > 0n && reserve1 > 0n ? 'ready' : 'empty'
}

function InitialLiquidity({
  tokenAddress,
  tokenSymbol,
  tokenDecimals,
  walletAddress,
  tradeLoading,
}: InitialLiquidityProps) {
  const [poolStatus, setPoolStatus] = useState<PoolStatus>('loading')
  const [checkedAddress, setCheckedAddress] = useState('')
  const [refreshCount, setRefreshCount] = useState(0)

  const [tokenInput, setTokenInput] = useState('')
  const [ethInput, setEthInput] = useState('')

  const [isSupplying, setIsSupplying] = useState(false)
  const [message, setMessage] = useState('')
  const [transactionHash, setTransactionHash] = useState('')

  // 토큰별 유동성 풀 상태 조회
  useEffect(() => {
    let canceled = false

    async function checkPool() {
      setPoolStatus('loading')
      setCheckedAddress('')

      try {
        const result = await getPoolStatus(tokenAddress)

        if (!canceled) {
          setCheckedAddress(tokenAddress.toLowerCase())
          setPoolStatus(result)
        }
      } catch (error) {
        console.error('풀 상태 조회 오류:', error)

        if (!canceled) {
          setCheckedAddress(tokenAddress.toLowerCase())
          setPoolStatus('error')
        }
      }
    }

    void checkPool()

    return () => {
      canceled = true
    }
  }, [tokenAddress, refreshCount])

  const isCurrentToken =
    checkedAddress === tokenAddress.toLowerCase()

  const tokenAmount = parsePositiveAmount(tokenInput, tokenDecimals)
  const ethAmount = parsePositiveAmount(ethInput, 18)

  // 입력한 유동성 비율로 초기 가격 계산
  let initialPrice = ''

  if (tokenAmount && ethAmount) {
    const priceInWei =
      (ethAmount * 10n ** BigInt(tokenDecimals)) / tokenAmount

    initialPrice =
      priceInWei > 0n
        ? formatUnits(priceInWei, 18)
        : '0.000000000000000001 미만'
  }

  // 초기 유동성 공급
  async function supplyLiquidity() {
    setMessage('')
    setTransactionHash('')

    if (!walletAddress) {
      setMessage('먼저 오른쪽 위에서 지갑을 연결해 주세요.')
      return
    }

    if (!tokenAmount || !ethAmount) {
      setMessage('토큰과 ETH 수량을 0보다 큰 숫자로 입력해 주세요.')
      return
    }

    const minTokenAmount = (tokenAmount * 99n) / 100n
    const minEthAmount = (ethAmount * 99n) / 100n

    if (minTokenAmount <= 0n || minEthAmount <= 0n) {
      setMessage('입력한 유동성 수량이 너무 작아요.')
      return
    }

    const provider = window.ethereum

    if (!provider) {
      setMessage('메타마스크를 찾을 수 없어요.')
      return
    }

    setIsSupplying(true)

    try {
      const walletClient = createWalletClient({
        chain: baseSepolia,
        transport: custom(provider),
      })

      const chainId = await walletClient.getChainId()
      const accounts = await walletClient.getAddresses()
      const account = accounts[0]

      if (chainId !== baseSepolia.id) {
        throw new Error('메타마스크 네트워크를 Base Sepolia로 변경해 주세요.')
      }

      if (
        !account ||
        account.toLowerCase() !== walletAddress.toLowerCase()
      ) {
        throw new Error('지갑 계정이 변경됐어요. 다시 연결해 주세요.')
      }

      // 이전 유동성 전송 기록 확인
      const pendingKey =
        `pending-liquidity:84532:${tokenAddress.toLowerCase()}`

      const previousHash = localStorage.getItem(pendingKey)

      if (previousHash && /^0x[0-9a-fA-F]{64}$/.test(previousHash)) {
        setMessage('이전에 전송한 유동성 트랜잭션을 확인하고 있어요.')

        // 영수증을 확인하지 못하면 새 트랜잭션을 보내지 않음
        const previousReceipt = await publicClient.getTransactionReceipt({
          hash: previousHash as `0x${string}`,
        })

        localStorage.removeItem(pendingKey)

        if (previousReceipt.status === 'success') {
          setTransactionHash(previousHash)
          setMessage('이전에 전송한 유동성 공급이 완료됐어요.')
          setRefreshCount((count) => count + 1)
          return
        }
      } else if (previousHash) {
        throw new Error(
          '이전 유동성 전송 기록을 확인할 수 없어요. BaseScan에서 확인해 주세요.',
        )
      }

      // 트랜잭션 전송 전 풀 상태 확인
      const currentPoolStatus = await getPoolStatus(tokenAddress)

      if (currentPoolStatus === 'ready') {
        setMessage('이미 유동성이 공급된 풀이 있어요.')
        setRefreshCount((count) => count + 1)
        return
      }

      // 지갑의 토큰과 ETH 잔액 확인
      const tokenBalance = await publicClient.readContract({
        address: tokenAddress,
        abi: erc20Abi,
        functionName: 'balanceOf',
        args: [account],
      })

      if (tokenBalance < tokenAmount) {
        throw new Error(`${tokenSymbol} 잔액이 부족해요.`)
      }

      const ethBalance = await publicClient.getBalance({
        address: account,
      })

      if (ethBalance <= ethAmount) {
        throw new Error('유동성과 수수료에 사용할 테스트 ETH가 부족해요.')
      }

      // Router의 토큰 사용 승인 확인
      const allowance = await publicClient.readContract({
        address: tokenAddress,
        abi: erc20Abi,
        functionName: 'allowance',
        args: [account, routerAddress],
      })

      if (allowance < tokenAmount) {
        setMessage(`메타마스크에서 ${tokenSymbol} 사용을 승인해 주세요.`)

        const approveHash = await walletClient.writeContract({
          account,
          address: tokenAddress,
          abi: erc20Abi,
          functionName: 'approve',
          args: [routerAddress, tokenAmount],
        })

        setMessage('토큰 사용 승인이 처리되는 중이에요.')

        const approvalReceipt =
          await publicClient.waitForTransactionReceipt({
            hash: approveHash,
            timeout: 120_000,
          })

        if (approvalReceipt.status !== 'success') {
          throw new Error('토큰 사용 승인에 실패했어요.')
        }
      }

      // 승인 대기 중 계정과 네트워크 변경 여부 확인
      const currentChainId = await walletClient.getChainId()
      const currentAccounts = await walletClient.getAddresses()

      if (
        currentChainId !== baseSepolia.id ||
        !currentAccounts[0] ||
        currentAccounts[0].toLowerCase() !== account.toLowerCase()
      ) {
        throw new Error('지갑 계정 또는 네트워크가 변경됐어요.')
      }

      // 승인 중 다른 사람이 풀을 만들었는지 재확인
      const updatedPoolStatus = await getPoolStatus(tokenAddress)

      if (updatedPoolStatus === 'ready') {
        setMessage('승인하는 동안 풀이 생성됐어요. 상태를 새로고침했어요.')
        setRefreshCount((count) => count + 1)
        return
      }

      const deadline = BigInt(
        Math.floor(Date.now() / 1000) + 20 * 60,
      )

      setMessage('유동성 공급 가능 여부를 확인하고 있어요.')

      const { request } = await publicClient.simulateContract({
        account,
        address: routerAddress,
        abi: routerAbi,
        functionName: 'addLiquidityETH',
        args: [
          tokenAddress,
          tokenAmount,
          minTokenAmount,
          minEthAmount,
          account,
          deadline,
        ],
        value: ethAmount,
      })

      setMessage('메타마스크에서 유동성 공급을 승인해 주세요.')

      const hash = await walletClient.writeContract(request)

      // 결과가 확인되지 않은 트랜잭션 해시를 브라우저에 저장
      localStorage.setItem(pendingKey, hash)
      setTransactionHash(hash)

      setMessage('유동성 공급 트랜잭션이 처리되는 중이에요.')

      const receipt = await publicClient.waitForTransactionReceipt({
        hash,
        timeout: 120_000,
      })

      localStorage.removeItem(pendingKey)

      if (receipt.status !== 'success') {
        throw new Error('유동성 공급 트랜잭션이 실패했어요.')
      }

      setMessage(`${tokenSymbol}/ETH 유동성 공급이 완료됐어요!`)
      setRefreshCount((count) => count + 1)
    } catch (error) {
      console.error('유동성 공급 오류:', error)

      setMessage(
        '유동성 공급을 완료하지 못했어요. 트랜잭션을 보냈다면 BaseScan에서 결과를 확인한 뒤 다시 시도해 주세요.',
      )
    } finally {
      setIsSupplying(false)
    }
  }

  return (
    <div className="card form-card liquidity-card">
      <span className="trade-card-label">LIQUIDITY</span>
      <h2>초기 유동성 공급</h2>

      {(!isCurrentToken || poolStatus === 'loading') && (
        <p>유동성 풀 상태를 확인하고 있어요...</p>
      )}

      {isCurrentToken && poolStatus === 'ready' && (
        <p>이 토큰에는 이미 유동성이 공급되어 있어요.</p>
      )}

      {isCurrentToken && poolStatus === 'error' && (
        <p>풀 상태를 확인하지 못했어요. 다시 확인해 주세요.</p>
      )}

      {isCurrentToken && poolStatus === 'empty' && (
        <>
          <p className="trade-help">
            유동성이 없어요. 토큰과 ETH를 공급하면 거래할 수 있어요.
            처음 공급하는 두 수량의 비율로 초기 가격이 정해져요.
          </p>

          <label htmlFor="liquidityToken">
            공급할 {tokenSymbol} 수량
          </label>
          <input
            id="liquidityToken"
            type="text"
            inputMode="decimal"
            value={tokenInput}
            onChange={(event) => setTokenInput(event.target.value)}
            placeholder="예: 10"
            disabled={isSupplying || tradeLoading}
          />

          <label htmlFor="liquidityEth">공급할 ETH 수량</label>
          <input
            id="liquidityEth"
            type="text"
            inputMode="decimal"
            value={ethInput}
            onChange={(event) => setEthInput(event.target.value)}
            placeholder="예: 0.00001"
            disabled={isSupplying || tradeLoading}
          />

          {initialPrice && (
            <p>
              초기 가격: 1 {tokenSymbol} ≈ {initialPrice} ETH
            </p>
          )}

          <button
            className="primary-button"
            type="button"
            onClick={supplyLiquidity}
            disabled={isSupplying || tradeLoading}
          >
            {isSupplying ? '처리 중...' : '초기 유동성 공급하기'}
          </button>
        </>
      )}

      <button
        className="secondary-button"
        type="button"
        onClick={() => setRefreshCount((count) => count + 1)}
        disabled={isSupplying || tradeLoading || poolStatus === 'loading'}
        style={{ marginTop: '12px' }}
      >
        풀 상태 새로고침
      </button>

      {message && <p role="status">{message}</p>}

      {transactionHash && (
        <p>
          <a
            href={`https://sepolia.basescan.org/tx/${transactionHash}`}
            target="_blank"
            rel="noreferrer"
          >
            BaseScan에서 유동성 트랜잭션 확인
          </a>
        </p>
      )}
    </div>
  )
}

export default InitialLiquidity