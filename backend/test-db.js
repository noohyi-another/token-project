// .env 파일의 환경 변수를 불러옴
require('dotenv').config()

const { Client } = require('pg')

// DB 연결 주소로 PostgreSQL 클라이언트 생성
const client = new Client({
  connectionString: process.env.DATABASE_URL,
})

async function testConnection() {
  try {
    // DB에 연결하고 간단한 쿼리 실행
    await client.connect()

    console.log('DB 연결 성공!')
    
    // tokens 테이블에 저장된 토큰 조회
    const result = await client.query('SELECT * FROM public.tokens')
    console.log('저장된 토큰:', result.rows)
  } catch (error) {
    console.error('DB 연결 실패:', error.message)
  } finally {
    // 연결 종료
    await client.end()
  }
}

testConnection()