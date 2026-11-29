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

// Base Sepolia 네트워크 ID
const BASE_SEPOLIA_CHAIN_ID = 84532

// 사용자가 사이트에서 연결을 유지할지 여부
const WALLET_CONNECTED_KEY = 'token-project-wallet-connected'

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

    // 비동기 조회 중 컴포넌트가 종료된 경우 상태 변경 방지
    let active = true

    // 기존 연결 계정과 네트워크 조회
    async function syncWallet() {
      if (!provider) return
    
      if (localStorage.getItem(WALLET_CONNECTED_KEY) !== 'true') {
        return
      }

      try {
        const walletClient = createWalletClient({
          transport: custom(provider),
        })

        // getAddresses는 연결 팝업 없이 이미 허용된 계정을 조회
        const addresses = await walletClient.getAddresses()
        const chainId = await walletClient.getChainId()

        if (!active || localStorage.getItem(WALLET_CONNECTED_KEY) !== 'true') {
          return
        }

        if (!addresses[0]) {
          setWalletAddress('')
          setWalletMessage('연결된 계정이 없어요. 다시 연결해 주세요.')
          return
        }

        if (chainId !== BASE_SEPOLIA_CHAIN_ID) {
          setWalletAddress('')
          setWalletMessage('사이트의 네트워크를 Base Sepolia로 변경해 주세요.')
          return
        }

        setWalletAddress(addresses[0])
        setWalletMessage('')
      } catch (error) {
        if (!active) return

        console.error('지갑 상태 조회 오류:', error)
        setWalletAddress('')
        setWalletMessage('지갑 상태를 확인하지 못했어요. 다시 연결해 주세요.')
      }
    }

    // 계정 또는 네트워크 변경 시 지갑 상태 갱신
    function handleWalletChange() {
      setWalletAddress('')
      void syncWallet()
    }

    void syncWallet()

    provider.on('accountsChanged', handleWalletChange)
    provider.on('chainChanged', handleWalletChange)

    return () => {
      active = false
      provider.removeListener('accountsChanged', handleWalletChange)
      provider.removeListener('chainChanged', handleWalletChange)
    }
  }, [])

  // 메타마스크 연결 요청
  async function connectWallet() {
    const provider = window.ethereum

    if (!provider) {
      setWalletMessage('메타마스크를 찾을 수 없어요.')
      return
    }

    try {
      setWalletMessage('')

      const walletClient = createWalletClient({
        transport: custom(provider),
      })

      const addresses = await walletClient.requestAddresses()
      const chainId = await walletClient.getChainId()

      if (chainId !== BASE_SEPOLIA_CHAIN_ID) {
        setWalletAddress('')
        setWalletMessage('사이트의 네트워크를 Base Sepolia로 변경해 주세요.')
        return
      }

      if (!addresses[0]) {
        setWalletMessage('연결된 계정을 찾을 수 없어요.')
        return
      }

      localStorage.setItem(WALLET_CONNECTED_KEY, 'true')
      setWalletAddress(addresses[0])
      setWalletMessage('')
    } catch (error) {
      console.error('지갑 연결 오류:', error)
      setWalletMessage('지갑 연결이 취소되었거나 실패했어요.')
    }
  }

  // 사이트 연결 상태 및 메타마스크 계정 접근 권한 해제
  async function disconnectWallet() {
    const provider = window.ethereum

    // 사이트의 자동 연결 복구 중지
    localStorage.removeItem(WALLET_CONNECTED_KEY)
    setWalletAddress('')

    if (!provider) {
      setWalletMessage('사이트 연결은 해제됐어요.')
      return
    }

    try {
      // 메타마스크에 부여된 계정 접근 권한 해제 요청
      await provider.request({
        method: 'wallet_revokePermissions',
        params: [{ eth_accounts: {} }],
      })

      // 실제로 사이트에서 접근 가능한 계정이 남아 있는지 확인
      const accounts = await provider.request({
        method: 'eth_accounts',
      })

      if (accounts.length === 0) {
        setWalletMessage('메타마스크 연결이 해제됐어요.')
      } else {
        setWalletMessage(
          '사이트 연결은 해제됐지만 메타마스크 연결을 확인해 주세요.',
        )
      }
    } catch (error) {
      console.error('메타마스크 연결 해제 오류:', error)
      setWalletMessage(
        '사이트 연결은 해제됐지만 메타마스크 권한 해제에 실패했어요.',
      )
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

            <div className="wallet-area">
              {walletAddress ? (
                <>
                  <span className="wallet-address">
                    {`${walletAddress.slice(0, 6)}...${walletAddress.slice(-4)}`}
                  </span>

                  <button
                    className="wallet-disconnect"
                    type="button"
                    onClick={disconnectWallet}
                  >
                    연결 해제
                  </button>
                </>
              ) : (
                <button
                  className="wallet-button"
                  type="button"
                  onClick={connectWallet}
                >
                  지갑 연결
                </button>
              )}

              {walletMessage && (
                <p className="wallet-message">{walletMessage}</p>
              )}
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
            <Route
              path="/trade"
              element={<TradePage walletAddress={walletAddress} />}
            />
            <Route
              path="/my-tokens"
              element={<MyTokensPage key={walletAddress} walletAddress={walletAddress} />}
            />
            <Route path="*" element={<NotFoundPage />} />
          </Routes>
        </main>
      </div>
    </BrowserRouter>
  )
}

export default App