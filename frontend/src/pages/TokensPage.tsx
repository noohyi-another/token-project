import { Link } from 'react-router'
import { useEffect, useState } from 'react'
import { formatUnits } from 'viem'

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

function TokensPage() {
  const [tokens, setTokens] = useState<Token[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')

  useEffect(() => {
    let canceled = false

    // 백엔드 API에서 토큰 목록 조회
    async function loadTokens() {
      try {
        const response = await fetch('http://localhost:3001/api/tokens')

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
          setError('토큰 목록을 불러오지 못했어요. 잠시 후 다시 시도해 주세요.')
        }
      } finally {
        if (!canceled) {
          setLoading(false)
        }
      }
    }

    loadTokens()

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
        <div className="card" key={`${token.chain_id}-${token.token_address}`}>
          <h2>{token.name} ({token.symbol})</h2>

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
          <Link
            className='primary-button'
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