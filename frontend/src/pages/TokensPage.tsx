import { useEffect, useState } from "react"
import { formatUnits } from "viem"

import { tokenFactoryAbi, tokenFactoryAddress } from "../contracts/tokenFactory"
import { publicClient } from "../lib/publicClient"
import { token } from "viem/actions"

type Token = {
    address: string
    creator: string
    name: string
    symbol: string
    initialSupply: bigint
}

function TokensPage() {
    const [tokens, setTokens] = useState<Token[]>([])
    const [loading, setLoading] = useState(true)
    const [error, setError] = useState('')

    useEffect(() => {
        let canceled = false
        
        async function loadToken() {
            try {
                const latesBlock = await publicClient.getBlockNumber()

                // 최근 200개 블록만 확인
                const fromBlock = latesBlock > 199n ? latesBlock - 199n : 0n

                const logs = await publicClient.getContractEvents({
                    address: tokenFactoryAddress,
                    abi: tokenFactoryAbi,
                    eventName: 'TokenCreated',
                    fromBlock,
                    toBlock: latesBlock,
                })

                const foundTokens: Token[] = logs.flatMap((log) => {
                    const { creator, tokenAddress, name, symbol, initialSupply } = log.args

                    if (
                        !creator ||
                        !tokenAddress ||
                        name === undefined ||
                        symbol === undefined ||
                        initialSupply === undefined
                    ) {
                        return []
                    }

                    return [{
                        address: tokenAddress,
                        creator,
                        name,
                        symbol,
                        initialSupply,
                    }]
                })

                if (!canceled) {
                    setTokens(foundTokens.reverse())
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

        loadToken()

        return () => {
            canceled = true
        }
    }, [])

    return (
        <section className="page">
            <span className="badge">EXPLORE</span>
            <h1>토큰 둘러보기</h1>

            <p className="description">
                최근 200개 블록에서 생성된 토큰을 보여줘요.
            </p>

            {loading && <div className="card empty-state">토큰을 불러오는 중이에요...</div>}

            {!loading && error && <div className="card empty-state">{error}</div>}

            {!loading && !error && tokens.length === 0 && (
                <div className="card empty-state">
                    최근 200개 블록에 생성된 토큰이 없어요.
                </div>
            )}

            {!loading && !error && tokens.map((token) => (
                <div className="card" key={token.address}>
                    <h2>{token.name} ({token.symbol})</h2>
                    <p>초기 발행량: {formatUnits(token.initialSupply, 18)} {token.symbol}</p>
                    <p>발행자: {token.creator}</p>
                    <p>
                        토큰 주소:{' '}
                        <a
                            href={`https://sepolia.basescan.org/token/${token.address}`}
                            target="_blank"
                            rel="noreferrer"
                        >
                            {token.address}
                        </a>
                    </p>
                </div>
            ))}
        </section>
    )
}

export default TokensPage