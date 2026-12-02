import { useEffect, useState } from 'react'
import { Link, useSearchParams } from 'react-router'
import {
  createPublicClient,
  createWalletClient,
  custom,
  formatUnits,
  http,
  isAddress,
  parseAbi,
  parseUnits,
} from 'viem'
import 'viem/window'
import { baseSepolia } from 'viem/chains'
import InitialLiquidity from './InitialLiquidity'
import { API_BASE_URL } from '../lib/api'

// Base Sepolia Uniswap V2 Router
const routerAddress = '0x1689E7B1F10000AE47eBfE339a4f69dECd19F602'

// Base Sepolia WETH
const wethAddress = '0x4200000000000000000000000000000000000006'

// ERC-20 잔액 조회 및 사용 승인
const erc20Abi = parseAbi([
  'function balanceOf(address account) view returns (uint256)',
  'function allowance(address owner, address spender) view returns (uint256)',
  'function approve(address spender, uint256 value) returns (bool)',
])

// 유동성 공급 및 토큰 교환
const routerAbi = parseAbi([
  'function getAmountsOut(uint256 amountIn, address[] path) view returns (uint256[] amounts)',
  'function swapExactETHForTokens(uint256 amountOutMin, address[] path, address to, uint256 deadline) payable returns (uint256[] amounts)',
  'function swapExactTokensForETH(uint256 amountIn, uint256 amountOutMin, address[] path, address to, uint256 deadline) returns (uint256[] amounts)',
])

// 블록체인 조회용 클라이언트
const publicClient = createPublicClient({
  chain: baseSepolia,
  transport: http('https://sepolia.base.org'),
})

// API에서 조회하는 토큰 정보

// MetaMask 토큰 추가 요청 (거절해도 생성이나 거래 결과에는 영향 없음)
async function watchToken(address: `0x${string}`, symbol: string, decimals: number, force = false) {
  try {
  const provider = window.ethereum
  if (!provider) return false
  const client = createWalletClient({ chain: baseSepolia, transport: custom(provider) })
  const accounts = await client.getAddresses()
  if (!accounts[0] || await client.getChainId() !== baseSepolia.id) return false
  const key = `watched-token:84532:${accounts[0].toLowerCase()}:${address.toLowerCase()}`
  if (!force && sessionStorage.getItem(key) === 'true') return true
    const added = await client.watchAsset({ type: 'ERC20', options: { address, symbol, decimals } })
    if (added) sessionStorage.setItem(key, 'true')
    return added
  } catch (error) {
    console.error('MetaMask 토큰 추가 오류:', error)
    return false
  }
}

type TradeToken = {
  token_address: string
  name: string
  symbol: string
  decimals: number
}

type TradePageProps = {
  walletAddress: string
}

// 수량 입력값을 토큰의 최소 단위로 변환
function parseTradeAmount(value: string, decimals: number): bigint | null {
  const input = value.trim()

  // 정수 또는 소수 형식만 허용
  if (!/^(?:\d+(?:\.\d+)?|\.\d+)$/.test(input)) {
    return null
  }

  const decimalPart = input.split('.')[1] ?? ''

  // 허용 자릿수를 넘는 입력은 반올림하지 않고 거부
  if (decimalPart.length > decimals) {
    return null
  }

  try {
    const normalized = input.startsWith('.') ? `0${input}` : input
    const amount = parseUnits(normalized, decimals)
    const maxUint256 = (1n << 256n) - 1n

    if (amount <= 0n || amount > maxUint256) {
      return null
    }

    return amount
  } catch {
    return null
  }
}

function TradePage({ walletAddress }: TradePageProps) {
  const [searchParams] = useSearchParams()
  const selectedAddress = searchParams.get('token')

  const [selectedToken, setSelectedToken] = useState<TradeToken | null>(null)
  const [tokenLoading, setTokenLoading] = useState(true)
  const [tokenError, setTokenError] = useState('')

  const [buyAmount, setBuyAmount] = useState('')
  const [sellAmount, setSellAmount] = useState('')
  const [isLoading, setIsLoading] = useState(false)

  const [message, setMessage] = useState('')
  const [transactionHash, setTransactionHash] = useState('')
  const [walletNotice, setWalletNotice] = useState('')

  // URL의 토큰 주소와 DB에 등록된 토큰 비교
  useEffect(() => {
    let canceled = false

    async function loadSelectedToken() {
      setTokenLoading(true)
      setTokenError('')
      setSelectedToken(null)

      if (!selectedAddress) {
        setTokenError('토큰 둘러보기에서 거래할 토큰을 선택해 주세요.')
        setTokenLoading(false)
        return
      }

      if (!isAddress(selectedAddress)) {
        setTokenError('올바르지 않은 토큰 주소예요.')
        setTokenLoading(false)
        return
      }

      try {
        const response = await fetch(`${API_BASE_URL}/api/tokens`)

        if (!response.ok) {
          throw new Error('토큰 목록 조회 실패')
        }

        const tokens: TradeToken[] = await response.json()

        const token = tokens.find(
          (item) =>
            item.token_address.toLowerCase() === selectedAddress.toLowerCase(),
        )

        if (!canceled) {
          if (token && isAddress(token.token_address)) {
            setSelectedToken(token)
          } else {
            setTokenError('등록된 토큰을 찾지 못했어요.')
          }
        }
      } catch (error) {
        console.error('토큰 조회 오류:', error)

        if (!canceled) {
          setTokenError(
            '토큰 정보를 불러오지 못했어요. 백엔드 서버를 확인해 주세요.',
          )
        }
      } finally {
        if (!canceled) {
          setTokenLoading(false)
        }
      }
    }

    loadSelectedToken()

    return () => {
      canceled = true
    }
  }, [selectedAddress])

  // 현재 선택된 토큰 주소를 viem 주소 타입으로 확인
  const tokenAddress =
    selectedToken && isAddress(selectedToken.token_address)
      ? selectedToken.token_address
      : null

  const tokenSymbol = selectedToken?.symbol ?? ''
  const tokenDecimals = selectedToken?.decimals ?? 18

  // 연결된 지갑, 계정, 네트워크 확인
  async function getWallet() {
    if (!walletAddress) {
      throw new Error('먼저 오른쪽 위에서 지갑을 연결해 주세요.')
    }

    const provider = window.ethereum

    if (!provider) {
      throw new Error('메타마스크를 찾을 수 없어요.')
    }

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

    if (!account || account.toLowerCase() !== walletAddress.toLowerCase()) {
      throw new Error('지갑 계정이 변경됐어요. 지갑을 다시 연결해 주세요.')
    }

    return { walletClient, account }
  }

  // 승인 이후에도 같은 계정과 네트워크인지 확인
  async function checkWallet(
    walletClient: Awaited<ReturnType<typeof getWallet>>['walletClient'],
    account: `0x${string}`,
  ) {
    const chainId = await walletClient.getChainId()
    const accounts = await walletClient.getAddresses()

    if (
      chainId !== baseSepolia.id ||
      !accounts[0] ||
      accounts[0].toLowerCase() !== account.toLowerCase()
    ) {
      throw new Error('지갑 계정 또는 네트워크가 변경됐어요. 다시 시도해 주세요.')
    }
  }

  // ETH로 선택한 토큰 구매
  async function buyToken() {
    setMessage('')
    setTransactionHash('')

    if (!tokenAddress) {
      setMessage('거래할 토큰을 선택해 주세요.')
      return
    }

    const ethAmount = parseTradeAmount(buyAmount, 18)

    if (ethAmount === null) {
      setMessage('ETH 수량을 0보다 큰 숫자로 입력해 주세요. 소수점은 18자리까지 가능해요.')
      return
    }

    setIsLoading(true)

    try {
      const { walletClient, account } = await getWallet()

      const path = [wethAddress, tokenAddress] as const

      setMessage(`현재 풀에서 받을 수 있는 ${tokenSymbol} 수량을 조회하고 있어요.`)

      const amounts = await publicClient.readContract({
        address: routerAddress,
        abi: routerAbi,
        functionName: 'getAmountsOut',
        args: [ethAmount, path],
      })

      const expectedAmount = amounts[1]

      if (!expectedAmount || expectedAmount <= 0n) {
        throw new Error('예상 수령량을 계산하지 못했어요.')
      }

      // 최소 수령량: 예상 수령량의 99%
      const minAmount = (expectedAmount * 99n) / 100n

      if (minAmount <= 0n) {
        throw new Error('최소 수령량이 너무 작아요.')
      }

      await checkWallet(walletClient, account)

      const deadline = BigInt(Math.floor(Date.now() / 1000) + 20 * 60)

      const { request } = await publicClient.simulateContract({
        account,
        address: routerAddress,
        abi: routerAbi,
        functionName: 'swapExactETHForTokens',
        args: [minAmount, path, account, deadline],
        value: ethAmount,
      })

      const expected = formatUnits(expectedAmount, tokenDecimals)
      const minimum = formatUnits(minAmount, tokenDecimals)

      setMessage(
        `예상 수령량: ${expected} ${tokenSymbol} / 최소 수령량: ${minimum} ${tokenSymbol}. 메타마스크에서 거래를 확인해 주세요.`,
      )

      const hash = await walletClient.writeContract(request)
      setTransactionHash(hash)

      setMessage('구매 트랜잭션이 처리되는 중이에요.')

      const receipt = await publicClient.waitForTransactionReceipt({
        hash,
        timeout: 120_000,
      })

      if (receipt.status !== 'success') {
        throw new Error('구매 트랜잭션이 실패했어요.')
      }

      setMessage(`${tokenSymbol} 구매가 완료됐어요!`)
      const added = await watchToken(tokenAddress, tokenSymbol, tokenDecimals)
      setWalletNotice(added ? 'MetaMask 토큰 추가 요청이 완료됐어요.' : 'MetaMask에 추가하지 못했어요. 아래 버튼으로 다시 요청할 수 있어요.')
    } catch (error) {
      console.error('토큰 구매 오류:', error)

      setMessage(
        '구매하지 못했어요. 지갑 연결과 네트워크, 풀의 유동성을 확인해 주세요. 트랜잭션을 보냈다면 BaseScan에서 결과를 먼저 확인해 주세요.',
      )
    } finally {
      setIsLoading(false)
    }
  }

  // 선택한 토큰을 ETH로 판매
  async function sellToken() {
    setMessage('')
    setTransactionHash('')

    if (!tokenAddress) {
      setMessage('거래할 토큰을 선택해 주세요.')
      return
    }

    const tokenAmount = parseTradeAmount(sellAmount, tokenDecimals)

    if (tokenAmount === null) {
      setMessage(
        `${tokenSymbol} 수량을 0보다 큰 숫자로 입력해 주세요. 소수점은 ${tokenDecimals}자리까지 가능해요.`,
      )
      return
    }

    setIsLoading(true)

    try {
      const { walletClient, account } = await getWallet()

      const tokenBalance = await publicClient.readContract({
        address: tokenAddress,
        abi: erc20Abi,
        functionName: 'balanceOf',
        args: [account],
      })

      if (tokenBalance < tokenAmount) {
        throw new Error('판매할 토큰 수량이 지갑 잔액보다 많아요.')
      }

      const allowance = await publicClient.readContract({
        address: tokenAddress,
        abi: erc20Abi,
        functionName: 'allowance',
        args: [account, routerAddress],
      })

      if (allowance < tokenAmount) {
        setMessage(`메타마스크에서 ${tokenSymbol} 사용 승인을 확인해 주세요.`)

        const approveHash = await walletClient.writeContract({
          account,
          address: tokenAddress,
          abi: erc20Abi,
          functionName: 'approve',
          args: [routerAddress, tokenAmount],
        })

        setMessage('토큰 사용 승인이 처리되는 중이에요.')

        const approveReceipt = await publicClient.waitForTransactionReceipt({
          hash: approveHash,
          timeout: 120_000,
        })

        if (approveReceipt.status !== 'success') {
          throw new Error('토큰 사용 승인에 실패했어요.')
        }
      }

      await checkWallet(walletClient, account)

      const path = [tokenAddress, wethAddress] as const

      setMessage('현재 풀에서 받을 수 있는 ETH 수량을 조회하고 있어요.')

      const amounts = await publicClient.readContract({
        address: routerAddress,
        abi: routerAbi,
        functionName: 'getAmountsOut',
        args: [tokenAmount, path],
      })

      const expectedAmount = amounts[1]

      if (!expectedAmount || expectedAmount <= 0n) {
        throw new Error('예상 수령량을 계산하지 못했어요.')
      }

      const minAmount = (expectedAmount * 99n) / 100n

      if (minAmount <= 0n) {
        throw new Error('최소 수령량이 너무 작아요.')
      }

      const deadline = BigInt(Math.floor(Date.now() / 1000) + 20 * 60)

      const { request } = await publicClient.simulateContract({
        account,
        address: routerAddress,
        abi: routerAbi,
        functionName: 'swapExactTokensForETH',
        args: [tokenAmount, minAmount, path, account, deadline],
      })

      const expected = formatUnits(expectedAmount, 18)
      const minimum = formatUnits(minAmount, 18)

      setMessage(
        `예상 수령량: ${expected} ETH / 최소 수령량: ${minimum} ETH. 메타마스크에서 거래를 확인해 주세요.`,
      )

      const hash = await walletClient.writeContract(request)
      setTransactionHash(hash)

      setMessage('판매 트랜잭션이 처리되는 중이에요.')

      const receipt = await publicClient.waitForTransactionReceipt({
        hash,
        timeout: 120_000,
      })

      if (receipt.status !== 'success') {
        throw new Error('판매 트랜잭션이 실패했어요.')
      }

      setMessage(`${tokenSymbol} 판매가 완료됐어요!`)
    } catch (error) {
      console.error('토큰 판매 오류:', error)

      setMessage(
        '판매하지 못했어요. 지갑 잔액과 네트워크, 풀의 유동성을 확인해 주세요. 트랜잭션을 보냈다면 BaseScan에서 결과를 먼저 확인해 주세요.',
      )
    } finally {
      setIsLoading(false)
    }
  }

  return (
    <section className="page trade-page">
      <span className="badge">TRADE</span>
      <h1>토큰 거래</h1>

      {tokenLoading && (
        <div className="card empty-state">
          토큰 정보를 불러오는 중이에요...
        </div>
      )}

      {!tokenLoading && tokenError && (
        <div className="card">
          <p>{tokenError}</p>
          <Link to="/tokens">토큰 둘러보기로 이동</Link>
        </div>
      )}

      {!tokenLoading && selectedToken && tokenAddress && (
        <>
          <p className="description">
            {selectedToken.name} ({tokenSymbol})과 ETH를 교환해 보세요.
          </p>

          <p className="trade-help">
            선택한 토큰 주소: {tokenAddress}
          </p>

          <button className="secondary-button" type="button" disabled={isLoading} onClick={async () => {
            const added = await watchToken(tokenAddress, tokenSymbol, tokenDecimals, true)
            setWalletNotice(added ? 'MetaMask 토큰 추가 요청이 완료됐어요.' : 'MetaMask 토큰 추가가 취소되었거나 실패했어요.')
          }}>MetaMask에 토큰 추가</button>
          {walletNotice && <p role="status">{walletNotice}</p>}
          <div className="trade-grid">
            <div className="trade-left" style={{ display: 'flex', flexDirection: 'column', gap: '20px', minWidth: 0 }}>
            {/* 토큰 교환 */}
            <div className="card form-card trade-card">
              <div className="trade-card-header">
                <div>
                  <span className="trade-card-label">SWAP</span>
                  <h2>토큰 교환</h2>
                </div>

                <span className="network-label">Base Sepolia</span>
              </div>

              <p className="trade-card-description">
                ETH와 {tokenSymbol}을 서로 교환할 수 있어요.
              </p>

              <div className="trade-section">
                <label htmlFor="buyAmount">{tokenSymbol} 구매</label>

                <p className="trade-help">
                  사용할 ETH 수량을 입력해 주세요.
                </p>

                <div className="amount-field">
                  <input
                    id="buyAmount"
                    type="text"
                    inputMode="decimal"
                    value={buyAmount}
                    onChange={(event) => setBuyAmount(event.target.value)}
                    placeholder="0.000001"
                    disabled={isLoading}
                  />
                  <span>ETH</span>
                </div>

                <button
                  className="primary-button trade-action"
                  type="button"
                  onClick={buyToken}
                  disabled={isLoading}
                >
                  {isLoading ? '처리 중...' : `${tokenSymbol} 구매하기`}
                </button>
              </div>

              <div className="trade-divider" />

              <div className="trade-section">
                <label htmlFor="sellAmount">{tokenSymbol} 판매</label>

                <p className="trade-help">
                  판매할 {tokenSymbol} 수량을 입력해 주세요.
                </p>

                <div className="amount-field">
                  <input
                    id="sellAmount"
                    type="text"
                    inputMode="decimal"
                    value={sellAmount}
                    onChange={(event) => setSellAmount(event.target.value)}
                    placeholder="0.5"
                    disabled={isLoading}
                  />
                  <span>{tokenSymbol}</span>
                </div>

                <button
                  className="secondary-button trade-action"
                  type="button"
                  onClick={sellToken}
                  disabled={isLoading}
                >
                  {isLoading ? '처리 중...' : `${tokenSymbol} 판매하기`}
                </button>
              </div>
            </div>

            <InitialLiquidity
              key={tokenAddress}
              tokenAddress={tokenAddress}
              tokenSymbol={tokenSymbol}
              tokenDecimals={tokenDecimals}
              walletAddress={walletAddress}
              tradeLoading={isLoading}
            />
            </div>

            <div className="trade-side">

            <div className="card trade-progress" role="status" aria-live="polite">
              <span className="trade-card-label">PROGRESS</span>
              <h2>거래 진행 상황</h2>
              {message ? <p>{message}</p> : <p>거래를 시작하면 진행 상황이 여기에 표시돼요.</p>}
              {transactionHash && (
                <a
                  href={`https://sepolia.basescan.org/tx/${transactionHash}`}
                  target="_blank"
                  rel="noreferrer"
                >
                  BaseScan에서 트랜잭션 확인 →
                </a>
              )}
            </div>

            <div className="card trade-guide">
              <span className="trade-card-label">TRADE GUIDE</span>
              <h2>거래 안내</h2>
              <div className="trade-guide-item">
                <h3>예상 수령량</h3>
                <p>거래 버튼을 누르면 현재 풀 상태를 기준으로 조회해요. 교환 수수료와 거래에 따른 풀 가격 변화가 반영되어, 현재 가격으로 단순 계산한 수량과 다를 수 있어요.</p>
              </div>
              <div className="trade-guide-item">
                <h3>최소 수령량</h3>
                <p>조회한 예상 수령량의 99%로 설정돼요. 거래가 처리될 때 수령량이 이보다 적으면 거래가 실패할 수 있어요.</p>
              </div>
              <div className="trade-guide-item">
                <h3>유동성과 수수료</h3>
                <p>풀의 유동성에 비해 거래량이 크면 가격 영향이 커질 수 있어요. 네트워크 수수료는 별도로 테스트 ETH에서 지불해요.</p>
              </div>
            </div>
            </div>
          </div>

        </>
      )}

      {/* 토큰 선택이 해제된 동안에도 진행 결과 표시 */}
      {(!selectedToken || !tokenAddress) && (message || transactionHash) && (
        <div className="trade-status" role="status" aria-live="polite">
          {message && <p>{message}</p>}

          {transactionHash && (
            <a
              href={`https://sepolia.basescan.org/tx/${transactionHash}`}
              target="_blank"
              rel="noreferrer"
            >
              BaseScan에서 트랜잭션 확인 →
            </a>
          )}
        </div>
      )}
    </section>
  )
}

export default TradePage