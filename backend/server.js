// 환경 변수 불러오기
require('dotenv').config()

const express = require('express')
const cors = require('cors')
const { Pool } = require('pg')
const {
  createPublicClient,
  http,
  parseAbi,
  parseEventLogs,
  erc20Abi,
  isAddress,
  isHash,
  formatUnits,
} = require('viem')
const { baseSepolia } = require('viem/chains')

const app = express()
const port = process.env.PORT || 3001

app.use(cors())
app.use(express.json())

// PostgreSQL 연결 풀
const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
})

// Base Sepolia 조회 클라이언트
const publicClient = createPublicClient({
  chain: baseSepolia,
  transport: http('https://sepolia.base.org'),
})

// 플랫폼 토큰 생성 컨트랙트
const tokenFactoryAddress =
  '0x3c4a455dc20ce0AD6397E2c857DDAAc36DFe2f61'

// Base Sepolia Uniswap V2 Router와 WETH
const routerAddress =
  '0x1689E7B1F10000AE47eBfE339a4f69dECd19F602'

const wethAddress =
  '0x4200000000000000000000000000000000000006'

const zeroAddress =
  '0x0000000000000000000000000000000000000000'

// 가격 자동 확인 간격: 1시간
const PRICE_CHECK_INTERVAL = 60 * 60 * 1000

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

// 토큰 생성 이벤트
const tokenCreatedAbi = [
  {
    type: 'event',
    name: 'TokenCreated',
    inputs: [
      { name: 'creator', type: 'address', indexed: true },
      { name: 'tokenAddress', type: 'address', indexed: true },
      { name: 'name', type: 'string', indexed: false },
      { name: 'symbol', type: 'string', indexed: false },
      { name: 'initialSupply', type: 'uint256', indexed: false },
    ],
  },
]

// DB에 저장된 토큰 목록 조회
app.get('/api/tokens', async (req, res) => {
  try {
    const result = await pool.query(
      'SELECT * FROM public.tokens ORDER BY created_at DESC',
    )

    res.json(result.rows)
  } catch (error) {
    console.error('토큰 목록 조회 오류:', error.message)

    res.status(500).json({
      message: '토큰 목록을 불러오지 못했어요.',
    })
  }
})

// 토큰 생성 기록을 확인하고 DB에 저장
app.post('/api/tokens', async (req, res) => {
  const transactionHash = req.body?.transactionHash

  if (typeof transactionHash !== 'string' || !isHash(transactionHash)) {
    return res.status(400).json({
      message: '올바른 트랜잭션 해시를 입력해 주세요.',
    })
  }

  try {
    const receipt = await publicClient.getTransactionReceipt({
      hash: transactionHash,
    })

    if (receipt.status !== 'success') {
      return res.status(400).json({
        message: '성공한 트랜잭션이 아니에요.',
      })
    }

    // 플랫폼 팩토리에서 발생한 로그 선택
    const factoryLogs = receipt.logs.filter(
      (log) =>
        log.address.toLowerCase() ===
        tokenFactoryAddress.toLowerCase(),
    )

    const events = parseEventLogs({
      abi: tokenCreatedAbi,
      eventName: 'TokenCreated',
      logs: factoryLogs,
    })

    const event = events[0]

    if (!event) {
      return res.status(400).json({
        message: '이 트랜잭션에서 토큰 생성 기록을 찾지 못했어요.',
      })
    }

    const {
      creator,
      tokenAddress,
      name,
      symbol,
      initialSupply,
    } = event.args

    const decimals = await publicClient.readContract({
      address: tokenAddress,
      abi: erc20Abi,
      functionName: 'decimals',
    })

    const result = await pool.query(
      `INSERT INTO public.tokens (
        chain_id,
        token_address,
        creator_address,
        name,
        symbol,
        decimals,
        initial_supply,
        transaction_hash,
        block_number,
        log_index
      )
      VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
      ON CONFLICT DO NOTHING
      RETURNING *`,
      [
        baseSepolia.id,
        tokenAddress.toLowerCase(),
        creator.toLowerCase(),
        name,
        symbol,
        decimals,
        initialSupply.toString(),
        transactionHash.toLowerCase(),
        receipt.blockNumber.toString(),
        event.logIndex,
      ],
    )

    if (result.rows.length === 0) {
      return res.status(200).json({
        message: '이미 등록된 토큰이에요.',
      })
    }

    res.status(201).json({
      message: '토큰을 등록했어요.',
      token: result.rows[0],
    })
  } catch (error) {
    console.error('토큰 등록 오류:', error.message)

    res.status(500).json({
      message: '토큰을 확인하거나 저장하지 못했어요.',
    })
  }
})

// 토큰과 WETH의 풀 상태 조회
async function getPoolState(tokenAddress) {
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
    return null
  }

  const [token0, reserves] = await Promise.all([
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
    token0.toLowerCase() === tokenAddress.toLowerCase()

  const tokenReserve = isToken0 ? reserve0 : reserve1
  const ethReserve = isToken0 ? reserve1 : reserve0

  if (tokenReserve === 0n || ethReserve === 0n) {
    return null
  }

  return {
    pairAddress: pairAddress.toLowerCase(),
    tokenReserve,
    ethReserve,
  }
}

// 풀 가격을 확인하고 이전 가격과 다르면 기록
async function recordPoolPrice(token, source) {
  const state = await getPoolState(token.token_address)

  if (!state) {
    return {
      status: 'empty',
      message: '유동성이 없어요.',
    }
  }

  const client = await pool.connect()

  try {
    await client.query('BEGIN')

    // 같은 풀의 가격 저장이 동시에 진행되지 않도록 잠금
    await client.query(
      'SELECT pg_advisory_xact_lock(hashtext($1))',
      [`${baseSepolia.id}:${state.pairAddress}`],
    )

    const lastResult = await client.query(
      `SELECT token_reserve, eth_reserve
       FROM public.pool_price_history
       WHERE chain_id = $1
         AND token_address = $2
         AND pair_address = $3
       ORDER BY recorded_at DESC, id DESC
       LIMIT 1`,
      [
        baseSepolia.id,
        token.token_address.toLowerCase(),
        state.pairAddress,
      ],
    )

    const last = lastResult.rows[0]

    // 소수 변환 없이 풀 수량 비율 비교
    const priceChanged =
      !last ||
      state.ethReserve * BigInt(last.token_reserve) !==
        BigInt(last.eth_reserve) * state.tokenReserve

    if (priceChanged) {
      await client.query(
        `INSERT INTO public.pool_price_history (
          chain_id,
          token_address,
          pair_address,
          token_reserve,
          eth_reserve,
          recorded_at,
          source
        )
        VALUES ($1, $2, $3, $4, $5, now(), $6)`,
        [
          baseSepolia.id,
          token.token_address.toLowerCase(),
          state.pairAddress,
          state.tokenReserve.toString(),
          state.ethReserve.toString(),
          source,
        ],
      )
    }

    await client.query('COMMIT')

    const priceInWei =
      (state.ethReserve * 10n ** BigInt(token.decimals)) /
      state.tokenReserve

    return {
      status: 'ready',
      changed: priceChanged,
      pairAddress: state.pairAddress,
      tokenReserve: formatUnits(
        state.tokenReserve,
        token.decimals,
      ),
      ethReserve: formatUnits(state.ethReserve, 18),
      price:
        priceInWei > 0n
          ? formatUnits(priceInWei, 18)
          : '0.000000000000000001 미만',
    }
  } catch (error) {
    await client.query('ROLLBACK')
    throw error
  } finally {
    client.release()
  }
}

// 토큰 하나의 가격 기록을 최신 30개 조회
app.get('/api/tokens/:address/prices', async (req, res) => {
  const address = req.params.address

  if (!isAddress(address)) {
    return res.status(400).json({
      message: '올바른 토큰 주소가 아니에요.',
    })
  }

  try {
    const result = await pool.query(
      `SELECT
        token_reserve,
        eth_reserve,
        recorded_at,
        source,
        block_number,
        transaction_hash,
        log_index
       FROM (
         SELECT *
         FROM public.pool_price_history
         WHERE chain_id = $1
           AND token_address = $2
         ORDER BY recorded_at DESC, id DESC
         LIMIT 30
       ) AS recent
       ORDER BY recorded_at ASC, id ASC`,
      [baseSepolia.id, address.toLowerCase()],
    )

    res.json(result.rows)
  } catch (error) {
    console.error('가격 기록 조회 오류:', error.message)

    res.status(500).json({
      message: '가격 기록을 불러오지 못했어요.',
    })
  }
})

// 요청 시 현재 풀 가격 확인
app.post('/api/tokens/:address/prices/refresh', async (req, res) => {
  const address = req.params.address

  if (!isAddress(address)) {
    return res.status(400).json({
      message: '올바른 토큰 주소가 아니에요.',
    })
  }

  try {
    const result = await pool.query(
      `SELECT token_address, decimals
       FROM public.tokens
       WHERE chain_id = $1
         AND lower(token_address) = $2
       LIMIT 1`,
      [baseSepolia.id, address.toLowerCase()],
    )

    const token = result.rows[0]

    if (!token) {
      return res.status(404).json({
        message: '등록된 토큰을 찾을 수 없어요.',
      })
    }

    const state = await recordPoolPrice(token, 'manual_refresh')

    res.json(state)
  } catch (error) {
    console.error('가격 새로고침 오류:', error.message)

    res.status(500).json({
      message: '현재 가격을 확인하지 못했어요.',
    })
  }
})

// 등록된 토큰의 풀 가격을 순서대로 확인
let isCheckingPrices = false

async function checkAllPoolPrices() {
  if (isCheckingPrices) {
    return
  }

  isCheckingPrices = true

  try {
    const result = await pool.query(
      `SELECT token_address, decimals
       FROM public.tokens
       WHERE chain_id = $1
       ORDER BY id ASC`,
      [baseSepolia.id],
    )

    for (const token of result.rows) {
      try {
        await recordPoolPrice(token, 'periodic')
      } catch (error) {
        console.error(
          `풀 가격 조회 오류 (${token.token_address}):`,
          error.message,
        )
      }
    }

    console.log('등록된 토큰의 풀 가격 확인 완료')
  } catch (error) {
    console.error('가격 자동 확인 오류:', error.message)
  } finally {
    isCheckingPrices = false
  }
}

app.listen(port, () => {
  console.log(`서버 실행 중: http://localhost:${port}`)

  // 서버 시작 직후 한 번 확인
  void checkAllPoolPrices()

  // 이후 1시간마다 확인
  setInterval(() => {
    void checkAllPoolPrices()
  }, PRICE_CHECK_INTERVAL)
})