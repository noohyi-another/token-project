import { Link } from 'react-router'

function HomePage() {
  return (
    <section className="hero">
      <span className="badge">BASE SEPOLIA</span>
      <h1>
        토큰을 만들고,
        <br />
        새로운 프로젝트를 만나보세요
      </h1>
      <p>토큰 발행부터 프로젝트 탐색, 거래까지 한곳에서.</p>

      <div className="actions">
        <Link className="primary-button" to="/create">
          토큰 만들기
        </Link>
        <Link className="secondary-button" to="/tokens">
          토큰 둘러보기
        </Link>
      </div>
    </section>
  )
}

export default HomePage