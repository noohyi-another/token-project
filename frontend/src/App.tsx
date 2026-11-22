import { useEffect, useState } from 'react'
import { createWalletClient, custom } from 'viem'
import 'viem/window'
import { BrowserRouter, Link, NavLink, Route, Routes } from 'react-router'

import HomePage from './pages/HomePage'
import CreatePage from './pages/CreatePage'
import TokensPage from './pages/TokensPage'
import TradePage from './pages/TradePage'
import MyTokensPage from './pages/MyTokensPage'

import './App.css'

function NotFoundPage() {
  return (
    <section className="page">
      <h1>페이지를 찾을 수 없어요</h1>
      <p className="description">
        <Link to="/">홈으로 돌아가기</Link>
      </p>
    </section>
  )
}

function App() {
  const [walletAddress, setWalletAddress] = useState('')
  const [walletMessage, setWalletMessage] = useState('')

  useEffect(() => {
    const provider = window.ethereum

    if (!provider) return

    function handleWalletChange() {
      setWalletAddress('')
      setWalletMessage('지갑 정보가 변경됐어요. 다시 연결해 주세요.')
    }

    provider.on('accountsChanged', handleWalletChange)
    provider.on('chainChanged', handleWalletChange)

    return () => {
      provider.removeListener('accountsChanged', handleWalletChange)
      provider.removeListener('chainChanged', handleWalletChange)
    }
  }, [])

  async function connectWallet() {
    if (!window.ethereum) {
      setWalletMessage('메타마스크를 찾을 수 없어요.')
      return
    }

    try {
      setWalletMessage('')

      const walletClient = createWalletClient({
        transport: custom(window.ethereum),
      })

      const addresses = await walletClient.requestAddresses()
      const chainId = await walletClient.getChainId()

      if (chainId !== 84532) {
        setWalletAddress('')
        setWalletMessage('메타마스크에서 Base Sepolia로 변경해 주세요.')
        return
      }

      if (!addresses[0]) {
        setWalletMessage('연결된 계정을 찾을 수 없어요.')
        return
      }

      setWalletAddress(addresses[0])
    } catch {
      setWalletMessage('지갑 연결이 취소되었거나 실패했어요.')
    }
  }

  return (
    <BrowserRouter>
      <div className="app">
        <header className="header">
          <div className="header-inner">
            <Link className="logo" to="/">
              TOKEN PROJECT
            </Link>

            <nav className="navigation" aria-label="주 메뉴">
              <NavLink className="nav-item" to="/" end>
                홈
              </NavLink>

              <NavLink className="nav-item" to="/tokens">
                토큰 둘러보기
              </NavLink>

              <NavLink className="nav-item" to="/create">
                토큰 생성
              </NavLink>

              <NavLink className="nav-item" to="/trade">
                거래
              </NavLink>

              <NavLink className="nav-item" to="/my-tokens">
                내 토큰
              </NavLink>
            </nav>

            <div>
              <button
                className="wallet-button"
                type="button"
                onClick={connectWallet}
              >
                {walletAddress
                  ? `${walletAddress.slice(0, 6)}...${walletAddress.slice(-4)}`
                  : '지갑 연결'}
              </button>

              {walletMessage && <p>{walletMessage}</p>}
            </div>
          </div>
        </header>

        <main className="main">
          <Routes>
            <Route path="/" element={<HomePage />} />
            <Route path="/tokens" element={<TokensPage />} />
            <Route 
              path="/create" 
              element={<CreatePage walletAddress={walletAddress} />} 
            />
            <Route path="/trade" element={<TradePage />} />
            <Route path="/my-tokens" element={<MyTokensPage />} />
            <Route path="*" element={<NotFoundPage />} />
          </Routes>
        </main>
      </div>
    </BrowserRouter>
  )
}

export default App