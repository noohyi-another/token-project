// 환경 변수 불러오기
require('dotenv').config()

const express = require('express')
const cors = require('cors')
const { Pool } = require('pg')
const {
  createPublicClient,
  http,
  parseEventLogs,
  erc20Abi,
  isHash,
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

// Base Sepolia 블록체인 조회 클라이언트
const publicClient = createPublicClient({
  chain: baseSepolia,
  transport: http('https://sepolia.base.org'),
})

// 플랫폼의 토큰 생성 컨트랙트
const tokenFactoryAddress =
  '0x3c4a455dc20ce0AD6397E2c857DDAAc36DFe2f61'

// 토큰 생성 이벤트 정의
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
    res.status(500).json({ message: '토큰 목록을 불러오지 못했어요.' })
  }
})

// 생성 트랜잭션을 확인하고 토큰 정보를 DB에 저장
app.post('/api/tokens', async (req, res) => {
  const transactionHash = req.body?.transactionHash

  if (typeof transactionHash !== 'string' || !isHash(transactionHash)) {
    return res.status(400).json({
      message: '올바른 트랜잭션 해시를 입력해 주세요.',
    })
  }

  try {
    // 트랜잭션 영수증과 실행 결과 확인
    const receipt = await publicClient.getTransactionReceipt({
      hash: transactionHash,
    })

    if (receipt.status !== 'success') {
      return res.status(400).json({
        message: '성공한 트랜잭션이 아니에요.',
      })
    }

    // 지정한 Factory에서 발생한 로그만 선택
    const factoryLogs = receipt.logs.filter(
      (log) =>
        log.address.toLowerCase() === tokenFactoryAddress.toLowerCase(),
    )

    // Factory 로그에서 토큰 생성 이벤트 추출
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

    const { creator, tokenAddress, name, symbol, initialSupply } = event.args

    // 생성된 토큰 컨트랙트에서 소수 자릿수 조회
    const decimals = await publicClient.readContract({
      address: tokenAddress,
      abi: erc20Abi,
      functionName: 'decimals',
    })

    // 주소와 해시를 소문자로 통일하고 중복 기록 방지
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

app.listen(port, () => {
  console.log(`서버 실행 중: http://localhost:${port}`)
})