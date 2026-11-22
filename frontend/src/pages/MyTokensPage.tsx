function MyTokensPage() {
  return (
    <section className="page">
      <span className="badge">MY TOKENS</span>
      <h1>내 토큰</h1>
      <p className="description">
        연결한 지갑과 관련된 토큰을 확인할 수 있어요.
      </p>
      <div className="card empty-state">
        지갑 연결 기능을 준비하고 있어요.
      </div>
    </section>
  )
}

export default MyTokensPage