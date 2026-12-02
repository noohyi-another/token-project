import { useEffect, useRef, useState } from 'react'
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

// Base Sepolia Uniswap V2 Router와 WETH
const routerAddress =
  '0x1689E7B1F10000AE47eBfE339a4f69dECd19F602'

const wethAddress =
  '0x4200000000000000000000000000000000000006'

const zeroAddress =
  '0x0000000000000000000000000000000000000000'

// 풀 주소와 수량 조회
const routerAbi = parseAbi([
  'function factory() view returns (address)',
])

const factoryAbi = parseAbi([
  'function getPair(address tokenA, address tokenB) view returns (address pair)',
])

const pairAbi = parseAbi([
  'function token0() view returns (address)',
  'function getReserves() view returns (uint112 reserve0, uint112 reserve1, uint32 blockTimestampLast)',
])

const publicClient = createPublicClient({
  chain: baseSepolia,
  transport: http('https://sepolia.base.org'),
})

// 백엔드의 토큰 정보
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

// 백엔드의 풀 가격 기록
type PriceRecord = {
  token_reserve: string
  eth_reserve: string
  recorded_at: string
  source: 'historical_transaction' | 'periodic' | 'manual_refresh'
  block_number: string | null
  transaction_hash: string | null
  log_index: number | null
}

type PoolStatus = 'loading' | 'ready' | 'empty' | 'error'

type PoolState = {
  status: PoolStatus
  tokenAmount: string
  ethAmount: string
  tokenPrice: string
}

type ChartPoint = {
  value: number
  priceText: string
  recordedAt: string
  source: PriceRecord['source']
}

const initialPoolState: PoolState = {
  status: 'loading',
  tokenAmount: '',
  ethAmount: '',
  tokenPrice: '',
}

// 풀 수량을 토큰 1개당 ETH 가격으로 변환
function calculatePrice(
  tokenReserve: bigint,
  ethReserve: bigint,
  decimals: number,
) {
  if (tokenReserve <= 0n || ethReserve <= 0n) {
    return null
  }

  // 소수점 아래 18자리의 wei보다 작은 값도 계산하기 위한 정밀도
  const precision = 36n
  const scaledPrice =
    (ethReserve * 10n ** BigInt(decimals) * 10n ** precision) /
    (tokenReserve * 10n ** 18n)

  if (scaledPrice === 0n) {
    return null
  }

  return formatUnits(scaledPrice, Number(precision))
}

// 가격 표시 자릿수 정리
function displayPrice(value: string) {
  const number = Number(value)

  if (!Number.isFinite(number)) {
    return value
  }

  if (number === 0) {
    return '0'
  }

  if (number < 0.00000001) {
    return number.toExponential(6)
  }

  return number.toFixed(12).replace(/0+$/, '').replace(/\.$/, '')
}

// 기록 시각 표시
function formatDate(value: string) {
  const date = new Date(value)

  if (Number.isNaN(date.getTime())) {
    return '시간 정보 없음'
  }

  return date.toLocaleString('ko-KR', {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  })
}

// 기록 방식 표시
function sourceLabel(source: PriceRecord['source']) {
  if (source === 'historical_transaction') {
    return '과거 트랜잭션'
  }

  if (source === 'manual_refresh') {
    return '수동 조회'
  }

  return '정기 조회'
}

type PriceChartProps = {
  symbol: string
  decimals: number
  records: PriceRecord[]
  loading: boolean
  error: string
}

// 가격 기록을 변화 순서대로 표시
function PriceChart({
  symbol,
  decimals,
  records,
  loading,
  error,
}: PriceChartProps) {
  const [selectedPoint, setSelectedPoint] = useState<ChartPoint | null>(null)
  const chartRef = useRef<HTMLDivElement>(null)

  function togglePoint(point: ChartPoint) {
    setSelectedPoint((previous) =>
      previous?.recordedAt === point.recordedAt &&
      previous?.priceText === point.priceText &&
      previous?.source === point.source
        ? null
        : point,
    )
  }

  useEffect(() => {
    function clearSelection(event: PointerEvent) {
      const target = event.target
      if (
        target instanceof Element &&
        chartRef.current?.contains(target) &&
        target.closest('[data-price-point]')
      ) return

      setSelectedPoint(null)
    }

    document.addEventListener('pointerdown', clearSelection)
    return () => document.removeEventListener('pointerdown', clearSelection)
  }, [])

  const points: ChartPoint[] = records.flatMap((record) => {
    try {
      const price = calculatePrice(
        BigInt(record.token_reserve),
        BigInt(record.eth_reserve),
        decimals,
      )

      if (!price) {
        return []
      }

      const value = Number(price)

      if (!Number.isFinite(value) || value <= 0) {
        return []
      }

      return [
        {
          value,
          priceText: price,
          recordedAt: record.recorded_at,
          source: record.source,
        },
      ]
    } catch {
      return []
    }
  })

  if (loading) {
    return (
      <div className="price-chart-empty">
        가격 기록을 불러오는 중이에요...
      </div>
    )
  }

  if (error) {
    return <div className="price-chart-empty">{error}</div>
  }

  if (points.length === 0) {
    return (
      <div className="price-chart-empty">
        아직 저장된 가격 기록이 없어요.
      </div>
    )
  }

  const width = 500
  const height = 190

  const left = 18
  const right = 18
  const top = 20
  const bottom = 20

  const chartWidth = width - left - right
  const chartHeight = height - top - bottom

  const values = points.map((point) => point.value)
  const minValue = Math.min(...values)
  const maxValue = Math.max(...values)
  const difference = maxValue - minValue

  // 변화가 없는 경우 선을 차트 중앙에 배치
  function getY(value: number) {
    if (difference === 0) {
      return height / 2
    }

    return top + ((maxValue - value) / difference) * chartHeight
  }

  function getX(index: number) {
    if (points.length === 1) {
      return width / 2
    }

    return left + (index / (points.length - 1)) * chartWidth
  }

  const polylinePoints = points
    .map((point, index) => `${getX(index)},${getY(point.value)}`)
    .join(' ')

  const firstPoint = points[0]
  const lastPoint = points[points.length - 1]

  return (
    <div className="price-chart" ref={chartRef}>
      <div className="price-chart-heading">
        <div>
          <span className="price-chart-label">PRICE HISTORY</span>
          <h3>{symbol} 가격 기록</h3>
        </div>

        <span className="price-chart-count">
          최근 {points.length}개
        </span>
      </div>

      <p className="price-chart-description">
        1 {symbol}당 테스트 ETH 기준 · 가격 확인 기록
      </p>

      <div className="price-chart-values">
        <span>최고 {displayPrice(maxValue.toString())} ETH</span>
        <span>최저 {displayPrice(minValue.toString())} ETH</span>
      </div>

      <div className="price-chart-graph">
        <svg
          viewBox={`0 0 ${width} ${height}`}
          role="group"
          aria-label={`${symbol}의 최근 가격 기록 ${points.length}개`}
          preserveAspectRatio="none"
        >
          <line
            x1={left}
            y1={height / 2}
            x2={width - right}
            y2={height / 2}
            stroke="#35374e"
            strokeDasharray="5 5"
          />

          {points.length > 1 && (
            <polyline
              points={polylinePoints}
              fill="none"
              stroke="#a89cff"
              strokeWidth="3"
              strokeLinejoin="round"
              strokeLinecap="round"
              vectorEffect="non-scaling-stroke"
            />
          )}

          {points.map((point, index) => (
            <circle
              key={`${point.recordedAt}-${point.source}-${index}`}
              cx={getX(index)}
              cy={getY(point.value)}
              r="5"
              fill="#c7bfff"
              stroke="#1b1d2c"
              strokeWidth="2"
              tabIndex={0}
              role="button"
              data-price-point="true"
              style={{ cursor: 'pointer' }}
              onClick={() => togglePoint(point)}
              onKeyDown={(event) => {
                if (event.key === 'Enter' || event.key === ' ') {
                  event.preventDefault()
                  togglePoint(point)
                }
              }}
              aria-label={`${formatDate(point.recordedAt)}, 1 ${symbol}당 ${point.priceText} ETH, ${sourceLabel(point.source)}`}
            >
              <title>
                {`${formatDate(point.recordedAt)}\n1 ${symbol} ≈ ${point.priceText} ETH\n${sourceLabel(point.source)}`}
              </title>
            </circle>
          ))}
        </svg>
      </div>

      <div className="price-chart-dates">
        <span>{formatDate(firstPoint.recordedAt)}</span>

        {points.length > 1 && (
          <span>{formatDate(lastPoint.recordedAt)}</span>
        )}
      </div>

      <p className="price-chart-note" aria-live="polite">
        {selectedPoint && points.some((point) =>
          point.recordedAt === selectedPoint.recordedAt &&
          point.priceText === selectedPoint.priceText &&
          point.source === selectedPoint.source,
        )
          ? `${formatDate(selectedPoint.recordedAt)} · 1 ${symbol} ≈ ${selectedPoint.priceText} ETH · ${sourceLabel(selectedPoint.source)}`
          : '차트의 점을 누르면 날짜와 가격을 볼 수 있어요.'}
      </p>

      {points.length === 1 && (
        <p className="price-chart-note">
          기록이 더 쌓이면 가격 변화를 선으로 볼 수 있어요.
        </p>
      )}

      <p className="price-chart-note">
        점은 기록 순서대로 같은 간격으로 표시돼요. 과거 거래 기록과
        주기적으로 확인한 가격이 함께 표시되며, 기록 사이의 모든 변화를
        의미하지는 않아요.
      </p>
    </div>
  )
}

type TokenCardProps = {
  token: Token
}

// 개별 토큰의 풀 상태와 가격 차트
function TokenCard({ token }: TokenCardProps) {
  const [poolState, setPoolState] =
    useState<PoolState>(initialPoolState)

  const [records, setRecords] = useState<PriceRecord[]>([])
  const [chartLoading, setChartLoading] = useState(true)
  const [chartError, setChartError] = useState('')
  const [refreshing, setRefreshing] = useState(false)
  const [refreshError, setRefreshError] = useState('')

  useEffect(() => {
    let canceled = false

    async function loadTokenInfo() {
      setPoolState(initialPoolState)
      setRecords([])
      setChartLoading(true)
      setChartError('')

      if (
        Number(token.chain_id) !== baseSepolia.id ||
        !isAddress(token.token_address)
      ) {
        if (!canceled) {
          setPoolState({
            ...initialPoolState,
            status: 'error',
          })
          setChartLoading(false)
        }
        return
      }

      try {
        // Router가 사용하는 Factory 조회
        const factoryAddress = await publicClient.readContract({
          address: routerAddress,
          abi: routerAbi,
          functionName: 'factory',
        })

        // 토큰과 WETH의 풀 조회
        const pairAddress = await publicClient.readContract({
          address: factoryAddress,
          abi: factoryAbi,
          functionName: 'getPair',
          args: [token.token_address, wethAddress],
        })

        if (pairAddress.toLowerCase() === zeroAddress) {
          if (!canceled) {
            setPoolState({
              ...initialPoolState,
              status: 'empty',
            })
            setChartLoading(false)
          }
          return
        }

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

        const isToken0 =
          token0Address.toLowerCase() ===
          token.token_address.toLowerCase()

        const tokenReserve = isToken0 ? reserve0 : reserve1
        const ethReserve = isToken0 ? reserve1 : reserve0

        if (tokenReserve <= 0n || ethReserve <= 0n) {
          if (!canceled) {
            setPoolState({
              ...initialPoolState,
              status: 'empty',
            })
            setChartLoading(false)
          }
          return
        }

        const price = calculatePrice(
          tokenReserve,
          ethReserve,
          token.decimals,
        )

        if (!canceled) {
          setPoolState({
            status: 'ready',
            tokenAmount: formatUnits(tokenReserve, token.decimals),
            ethAmount: formatUnits(ethReserve, 18),
            tokenPrice: price
              ? displayPrice(price)
              : '표시 가능한 범위 미만',
          })
        }

        try {
          const response = await fetch(
            `${API_BASE_URL}/api/tokens/${token.token_address}/prices`,
          )

          if (!response.ok) {
            throw new Error('가격 기록 요청 실패')
          }

          const data: PriceRecord[] = await response.json()

          if (!canceled) {
            setRecords(data)
          }
        } catch (error) {
          console.error('가격 기록 조회 오류:', error)

          if (!canceled) {
            setChartError('가격 기록을 불러오지 못했어요.')
          }
        } finally {
          if (!canceled) {
            setChartLoading(false)
          }
        }
      } catch (error) {
        console.error('유동성 풀 조회 오류:', error)

        if (!canceled) {
          setPoolState({
            ...initialPoolState,
            status: 'error',
          })
          setChartLoading(false)
        }
      }
    }

    void loadTokenInfo()

    return () => {
      canceled = true
    }
  }, [
    token.token_address,
    token.chain_id,
    token.decimals,
  ])

  // 현재 풀 상태를 확인하고 차트 기록 갱신
  async function refreshPool() {
    setRefreshing(true)
    setRefreshError('')

    try {
      const response = await fetch(
        `${API_BASE_URL}/api/tokens/${token.token_address}/prices/refresh`,
        {
          method: 'POST',
        },
      )

      if (!response.ok) {
        throw new Error('풀 상태 새로고침 실패')
      }

      const data: {
        status: 'ready' | 'empty'
        tokenReserve?: string
        ethReserve?: string
        price?: string
      } = await response.json()

      if (data.status === 'empty') {
        setPoolState({
          ...initialPoolState,
          status: 'empty',
        })
        return
      }

      if (
        data.tokenReserve === undefined ||
        data.ethReserve === undefined ||
        data.price === undefined
      ) {
        throw new Error('풀 상태 응답이 올바르지 않음')
      }

      setPoolState({
        status: 'ready',
        tokenAmount: data.tokenReserve,
        ethAmount: data.ethReserve,
        tokenPrice: data.price,
      })

      setChartLoading(true)
      setChartError('')

      const historyResponse = await fetch(
        `${API_BASE_URL}/api/tokens/${token.token_address}/prices`,
      )

      if (!historyResponse.ok) {
        throw new Error('가격 기록 새로고침 실패')
      }

      const history: PriceRecord[] = await historyResponse.json()
      setRecords(history)
    } catch (error) {
      console.error('풀 상태 새로고침 오류:', error)
      setRefreshError('새로고침하지 못했어요. 다시 시도해 주세요.')
    } finally {
      setRefreshing(false)
      setChartLoading(false)
    }
  }

  const statusText = {
    loading: '풀 확인 중',
    ready: '유동성 있음',
    empty: '유동성 없음',
    error: '확인 실패',
  }[poolState.status]

  return (
    <div className="card token-card">
      <div className="token-card-info">
        <h2>
          {token.name} ({token.symbol})
        </h2>

        <p>
          초기 발행량:{' '}
          {formatUnits(BigInt(token.initial_supply), token.decimals)}{' '}
          {token.symbol}
        </p>

        <div className="token-conditions">
          <strong>토큰 발행 조건 안내</strong>
          <p>
            해당 플랫폼에는 추가 발행과 발행자의 전송 제한 기능이 없어요.
          </p>
        </div>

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

        <div className="pool-status-row">
          <span
            className={`pool-status pool-status-${poolState.status}`}
            role="status"
            aria-live="polite"
          >
            {statusText}
          </span>

          <button
            type="button"
            className="secondary-button pool-refresh-button"
            disabled={poolState.status === 'loading' || refreshing}
            onClick={refreshPool}
          >
            {refreshing ? '확인 중...' : '상태 새로고침'}
          </button>
        </div>

        {refreshError && (
          <p className="token-refresh-error">{refreshError}</p>
        )}

        {poolState.status === 'ready' && (
          <div className="pool-amounts">
            <p>
              풀에 남은 토큰: {poolState.tokenAmount} {token.symbol}
            </p>

            <p>
              풀에 남은 ETH: {poolState.ethAmount} ETH
            </p>

            <p>
              현재 가격: 1 {token.symbol} ≈ {poolState.tokenPrice} ETH
            </p>
          </div>
        )}

        <Link
          className="primary-button token-trade-button"
          to={`/trade?token=${token.token_address}`}
        >
          거래하러 가기
        </Link>
      </div>

      <div className="token-card-chart">
        {poolState.status === 'ready' ? (
          <PriceChart
            symbol={token.symbol}
            decimals={token.decimals}
            records={records}
            loading={chartLoading}
            error={chartError}
          />
        ) : (
          <div className="price-chart-empty">
            {poolState.status === 'loading' &&
              '유동성 풀을 확인하는 중이에요...'}

            {poolState.status === 'empty' &&
              '유동성이 없어 가격 정보를 표시할 수 없어요.'}

            {poolState.status === 'error' &&
              '유동성 풀을 확인하지 못했어요.'}
          </div>
        )}
      </div>
    </div>
  )
}

function TokensPage() {
  const [tokens, setTokens] = useState<Token[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')

  useEffect(() => {
    let canceled = false

    // 백엔드에서 토큰 목록 조회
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
        <div className="card empty-state">{error}</div>
      )}

      {!loading && !error && tokens.length === 0 && (
        <div className="card empty-state">
          아직 등록된 토큰이 없어요.
        </div>
      )}

      {!loading &&
        !error &&
        tokens.map((token) => (
          <TokenCard
            key={`${token.chain_id}-${token.token_address}`}
            token={token}
          />
        ))}
    </section>
  )
}

export default TokensPage