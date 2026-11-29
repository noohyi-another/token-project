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

// Base Sepolia 블록체인 조회
const publicClient = createPublicClient({
  chain: baseSepolia,
  transport: http('https://sepolia.base.org'),
})

// ERC-20 토큰 잔액 조회
const erc20Abi = parseAbi([
  'function balanceOf(address account) view returns (uint256)',
])

// API에서 반환하는 토큰 정보
type Token = {
  chain_id: string
  token_address: string
  creator_address: string
  name: string
  symbol: string
  decimals: number
}

// 지갑 잔액을 포함한 토큰 정보
type OwnedToken = Token & {
  balance: bigint
}

type MyTokensPageProps = {
  walletAddress: string
}

function MyTokensPage({ walletAddress }: MyTokensPageProps) {
  const [tokens, setTokens] = useState<OwnedToken[]>([])
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [failedCount, setFailedCount] = useState(0)

  // 새로고침 요청 시 잔액을 다시 조회
  const [refreshCount, setRefreshCount] = useState(0)

  useEffect(() => {
    let canceled = false

    async function loadMyTokens() {
      // 연결된 지갑이 없으면 조회 중단
      if (!isAddress(walletAddress)) {
        setTokens([])
        setError('')
        setFailedCount(0)
        setLoading(false)
        return
      }

      setLoading(true)
      setError('')
      setFailedCount(0)
      setTokens([])

      try {
        // 플랫폼에 등록된 토큰 목록 조회
        const response = await fetch(`${API_BASE_URL}/api/tokens`)

        if (!response.ok) {
          throw new Error('토큰 목록 조회 실패')
        }

        const registeredTokens: Token[] = await response.json()

        // 각 토큰 컨트랙트에서 연결된 지갑의 잔액 조회
        const results = await Promise.allSettled(
          registeredTokens.map(async (token): Promise<OwnedToken> => {
            if (
              Number(token.chain_id) !== baseSepolia.id ||
              !isAddress(token.token_address)
            ) {
              throw new Error('올바르지 않은 토큰 네트워크 또는 주소')
            }

            const balance = await publicClient.readContract({
              address: token.token_address,
              abi: erc20Abi,
              functionName: 'balanceOf',
              args: [walletAddress],
            })

            return {
              ...token,
              balance,
            }
          }),
        )

        if (canceled) return

        const ownedTokens: OwnedToken[] = []
        let failures = 0

        results.forEach((result) => {
          if (result.status === 'fulfilled') {
            if (result.value.balance > 0n) {
              ownedTokens.push(result.value)
            }
          } else {
            failures += 1
            console.error('토큰 잔액 조회 오류:', result.reason)
          }
        })

        setTokens(ownedTokens)
        setFailedCount(failures)
      } catch (err) {
        console.error('내 토큰 목록 조회 오류:', err)

        if (!canceled) {
          setError(
            '토큰 목록을 불러오지 못했어요. 백엔드 서버를 확인해 주세요.',
          )
        }
      } finally {
        if (!canceled) {
          setLoading(false)
        }
      }
    }

    void loadMyTokens()

    // 이전 지갑의 조회 결과가 현재 화면에 반영되지 않도록 처리
    return () => {
      canceled = true
    }
  }, [walletAddress, refreshCount])

  return (
    <section className="page">
      <span className="badge">MY TOKENS</span>
      <h1>내 토큰</h1>

      <p className="description">
        연결한 지갑이 보유한 플랫폼 토큰을 확인할 수 있어요.
      </p>

      {!walletAddress && (
        <div className="card empty-state">
          먼저 오른쪽 위에서 지갑을 연결해 주세요.
        </div>
      )}

      {walletAddress && (
        <>
          <p className="description">
            연결된 지갑: {walletAddress}
          </p>

          <button
            className="secondary-button"
            type="button"
            onClick={() => setRefreshCount((count) => count + 1)}
            disabled={loading}
          >
            {loading ? '조회 중...' : '잔액 새로고침'}
          </button>

          {loading && (
            <div className="card empty-state">
              보유 토큰을 조회하고 있어요...
            </div>
          )}

          {!loading && error && (
            <div className="card empty-state">
              {error}
            </div>
          )}

          {!loading && !error && failedCount > 0 && (
            <div className="card">
              {failedCount}개 토큰의 잔액을 조회하지 못했어요.
              새로고침을 눌러 다시 확인해 주세요.
            </div>
          )}

          {!loading && !error && failedCount === 0 && tokens.length === 0 && (
            <div className="card empty-state">
              보유한 플랫폼 토큰이 없어요.
              <p>
                <Link to="/tokens">토큰 둘러보기</Link>
              </p>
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
                보유 수량:{' '}
                {formatUnits(token.balance, token.decimals)} {token.symbol}
              </p>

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
                className="primary-button"
                to={`/trade?token=${token.token_address}`}
              >
                거래하러 가기
              </Link>
            </div>
          ))}
        </>
      )}
    </section>
  )
}

export default MyTokensPage