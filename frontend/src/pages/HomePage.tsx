import { Link } from 'react-router'

function HomePage() {
  return (
    <section className="hero">
      <span className="badge">BASE SEPOLIA</span>
      <h1>
        나만의 토큰을 만들고,
        <br />
        자유롭게 거래해보세요
      </h1>
      <p>토큰 발행부터 유동성 공급, 거래까지 한번에.</p>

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