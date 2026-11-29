import { useEffect, useState } from 'react'
import { Link } from 'react-router'
import {
  createPublicClient,
  formatUnits,
  http,
  isAddress,
  parseAbi,
} from 'viem'
import { baseSepolia } from 'viem/chains'
import { API_BASE_URL } from '../lib/api'

// Base Sepolia Uniswap V2 Router
const routerAddress = '0x1689E7B1F10000AE47eBfE339a4f69dECd19F602'

// Base Sepolia WETH
const wethAddress = '0x4200000000000000000000000000000000000006'

// Factory에서 풀이 없을 때 반환하는 주소
const zeroAddress = '0x0000000000000000000000000000000000000000'

// Router가 사용하는 Factory 주소 조회
const routerAbi = parseAbi([
  'function factory() view returns (address)',
])

// 토큰과 WETH의 풀 주소 조회
const factoryAbi = parseAbi([
  'function getPair(address tokenA, address tokenB) view returns (address pair)',
])

// 풀의 자산 순서와 수량 조회
const pairAbi = parseAbi([
  'function token0() view returns (address)',
  'function getReserves() view returns (uint112 reserve0, uint112 reserve1, uint32 blockTimestampLast)',
])

// Base Sepolia 블록체인 조회
const publicClient = createPublicClient({
  chain: baseSepolia,
  transport: http('https://sepolia.base.org'),
})

// 백엔드 API에서 반환하는 토큰 정보
type Token = {
  id: string
  chain_id: string
  token_address: string
  creator_address: string
  name: string
  symbol: string
  decimals: number
  initial_supply: string
  transaction_hash: string
  block_number: string
  log_index: number
  created_at: string
}

type PoolStatus = 'loading' | 'ready' | 'empty' | 'error'

type PoolStatusBadgeProps = {
  tokenAddress: string
  chainId: string
  symbol: string
  decimals: number
}

// 개별 토큰의 풀 상태, 수량, 가격 표시
function PoolStatusBadge({
  tokenAddress,
  chainId,
  symbol,
  decimals,
}: PoolStatusBadgeProps) {
  const [status, setStatus] = useState<PoolStatus>('loading')
  const [refreshCount, setRefreshCount] = useState(0)

  const [poolTokenAmount, setPoolTokenAmount] = useState('')
  const [poolEthAmount, setPoolEthAmount] = useState('')
  const [tokenPrice, setTokenPrice] = useState('')

  useEffect(() => {
    let canceled = false

    async function checkPool() {
      setStatus('loading')
      setPoolTokenAmount('')
      setPoolEthAmount('')
      setTokenPrice('')

      // Base Sepolia 주소와 네트워크 확인
      if (
        Number(chainId) !== baseSepolia.id ||
        !isAddress(tokenAddress)
      ) {
        if (!canceled) {
          setStatus('error')
        }
        return
      }

      try {
        // Router가 사용하는 Factory 주소 조회
        const factoryAddress = await publicClient.readContract({
          address: routerAddress,
          abi: routerAbi,
          functionName: 'factory',
        })

        // 토큰과 WETH의 풀 주소 조회
        const pairAddress = await publicClient.readContract({
          address: factoryAddress,
          abi: factoryAbi,
          functionName: 'getPair',
          args: [tokenAddress, wethAddress],
        })

        if (pairAddress.toLowerCase() === zeroAddress) {
          if (!canceled) {
            setStatus('empty')
          }
          return
        }

        // 풀 자산의 순서와 보유 수량 조회
        const [token0Address, reserves] = await Promise.all([
          publicClient.readContract({
            address: pairAddress,
            abi: pairAbi,
            functionName: 'token0',
          }),

          publicClient.readContract({
            address: pairAddress,
            abi: pairAbi,
            functionName: 'getReserves',
          }),
        ])

        const [reserve0, reserve1] = reserves

        // token0가 선택한 토큰이면 reserve0가 토큰 수량
        const isToken0 =
          token0Address.toLowerCase() === tokenAddress.toLowerCase()

        const tokenReserve = isToken0 ? reserve0 : reserve1
        const ethReserve = isToken0 ? reserve1 : reserve0

        if (tokenReserve <= 0n || ethReserve <= 0n) {
          if (!canceled) {
            setStatus('empty')
          }
          return
        }

        // 최소 단위 수량을 화면 표시용 수량으로 변환
        const formattedTokenAmount = formatUnits(tokenReserve, decimals)
        const formattedEthAmount = formatUnits(ethReserve, 18)

        // 토큰 1개당 WETH 가격을 wei 단위로 계산
        const priceInWei =
          (ethReserve * 10n ** BigInt(decimals)) / tokenReserve

        if (!canceled) {
          setPoolTokenAmount(formattedTokenAmount)
          setPoolEthAmount(formattedEthAmount)

          // 1 wei보다 작은 가격은 0으로 표시하지 않도록 처리
          setTokenPrice(
            priceInWei > 0n
              ? formatUnits(priceInWei, 18)
              : '0.000000000000000001 미만',
          )

          setStatus('ready')
        }
      } catch (error) {
        console.error('유동성 풀 조회 오류:', error)

        if (!canceled) {
          setStatus('error')
        }
      }
    }

    void checkPool()

    return () => {
      canceled = true
    }
  }, [tokenAddress, chainId, decimals, refreshCount])

  const statusText = {
    loading: '풀 확인 중',
    ready: '유동성 있음',
    empty: '유동성 없음',
    error: '확인 실패',
  }[status]

  const statusColors = {
    loading: {
      color: '#c5c8d5',
      background: '#303244',
      border: '#505369',
    },
    ready: {
      color: '#9af0bd',
      background: '#173a2c',
      border: '#2f8056',
    },
    empty: {
      color: '#ffb3b3',
      background: '#462329',
      border: '#99454e',
    },
    error: {
      color: '#c5c8d5',
      background: '#303244',
      border: '#505369',
    },
  }[status]

  return (
    <div style={{ marginBottom: '20px' }}>
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          flexWrap: 'wrap',
          gap: '10px',
        }}
      >
        {/* 풀 상태 표시 */}
        <span
          role="status"
          aria-live="polite"
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            padding: '7px 12px',
            border: `1px solid ${statusColors.border}`,
            borderRadius: '999px',
            color: statusColors.color,
            background: statusColors.background,
            fontSize: '0.85rem',
            fontWeight: 700,
          }}
        >
          {statusText}
        </span>

        <button
          type="button"
          className="secondary-button"
          disabled={status === 'loading'}
          onClick={() => setRefreshCount((count) => count + 1)}
          aria-label={`${symbol} 풀 상태 새로고침`}
          style={{
            padding: '7px 12px',
            fontSize: '0.8rem',
          }}
        >
          상태 새로고침
        </button>
      </div>

      {/* 유동성이 있는 경우 풀의 수량과 가격 표시 */}
      {status === 'ready' && (
        <div style={{ marginTop: '14px' }}>
          <p>
            풀에 남은 토큰: {poolTokenAmount} {symbol}
          </p>

          <p>
            풀에 남은 ETH: {poolEthAmount} ETH
          </p>

          <p>
            현재 가격: 1 {symbol} ≈ {tokenPrice} ETH
          </p>
        </div>
      )}
    </div>
  )
}

function TokensPage() {
  const [tokens, setTokens] = useState<Token[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')

  useEffect(() => {
    let canceled = false

    // 백엔드 API에서 토큰 목록 조회
    async function loadTokens() {
      try {
        const response = await fetch(`${API_BASE_URL}/api/tokens`)

        if (!response.ok) {
          throw new Error('토큰 목록 요청 실패')
        }

        const data: Token[] = await response.json()

        if (!canceled) {
          setTokens(data)
        }
      } catch (err) {
        console.error('토큰 목록 조회 오류:', err)

        if (!canceled) {
          setError(
            '토큰 목록을 불러오지 못했어요. 잠시 후 다시 시도해 주세요.',
          )
        }
      } finally {
        if (!canceled) {
          setLoading(false)
        }
      }
    }

    void loadTokens()

    // 화면 이동 후 상태 변경 방지
    return () => {
      canceled = true
    }
  }, [])

  return (
    <section className="page">
      <span className="badge">EXPLORE</span>
      <h1>토큰 둘러보기</h1>

      <p className="description">
        플랫폼에서 생성하고 등록한 토큰을 보여줘요.
      </p>

      {loading && (
        <div className="card empty-state">
          토큰을 불러오는 중이에요...
        </div>
      )}

      {!loading && error && (
        <div className="card empty-state">
          {error}
        </div>
      )}

      {!loading && !error && tokens.length === 0 && (
        <div className="card empty-state">
          아직 등록된 토큰이 없어요.
        </div>
      )}

      {!loading && !error && tokens.map((token) => (
        <div
          className="card"
          key={`${token.chain_id}-${token.token_address}`}
        >
          <h2>
            {token.name} ({token.symbol})
          </h2>

          <p>
            초기 발행량:{' '}
            {formatUnits(BigInt(token.initial_supply), token.decimals)}{' '}
            {token.symbol}
          </p>

          <p>발행자: {token.creator_address}</p>

          <p>
            토큰 주소:{' '}
            <a
              href={`https://sepolia.basescan.org/token/${token.token_address}`}
              target="_blank"
              rel="noreferrer"
            >
              {token.token_address}
            </a>
          </p>

          {/* 토큰별 유동성 상태 */}
          <PoolStatusBadge
            tokenAddress={token.token_address}
            chainId={token.chain_id}
            symbol={token.symbol}
            decimals={token.decimals}
          />

          <Link
            className="primary-button"
            to={`/trade?token=${token.token_address}`}
          >
            거래하러 가기
          </Link>
        </div>
      ))}
    </section>
  )
}

export default TokensPage