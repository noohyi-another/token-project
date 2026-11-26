import { useState } from 'react'
import {
  createPublicClient,
  createWalletClient,
  custom,
  formatUnits,
  http,
  parseAbi,
  parseEther,
  parseUnits,
} from 'viem'
import 'viem/window'
import { baseSepolia } from 'viem/chains'

// Base Sepolia Uniswap V2 Router 주소
// Router를 통해 유동성 추가와 토큰 교환을 요청할 수 있어.
const routerAddress = '0x1689E7B1F10000AE47eBfE339a4f69dECd19F602'

// WEB 토큰 컨트랙트 주소
const tokenAddress = '0x2a751ca36e37cf97599d6f7e986cca27638098e7'

// Base Sepolia WETH 주소
const wethAddress = '0x4200000000000000000000000000000000000006'

// ERC-20 조회 및 승인 ABI
const erc20Abi = parseAbi([
  'function balanceOf(address account) view returns (uint256)',

  'function allowance(address owner, address spender) view returns (uint256)',

  'function approve(address spender, uint256 value) returns (bool)',
])

// 유동성 공급 및 스왑 Router ABI
const routerAbi = parseAbi([
  // 유동성 추가
  'function addLiquidityETH(address token, uint256 amountTokenDesired, uint256 amountTokenMin, uint256 amountETHMin, address to, uint256 deadline) payable returns (uint256 amountToken, uint256 amountETH, uint256 liquidity)',

  // 예상 수령량 조회
  'function getAmountsOut(uint256 amountIn, address[] path) view returns (uint256[] amounts)',

  // ETH로 토큰 구매
  'function swapExactETHForTokens(uint256 amountOutMin, address[] path, address to, uint256 deadline) payable returns (uint256[] amounts)',

  // 토큰을 ETH로 판매
  'function swapExactTokensForETH(uint256 amountIn, uint256 amountOutMin, address[] path, address to, uint256 deadline) returns (uint256[] amounts)',
])

// 양수 입력 및 소수점 자릿수 확인 후 최소 단위로 변환
function parseTradeAmount(value: string): bigint | null {
  const input = value.trim()
  if (!/^(?:\d+(?:\.\d{1,18})?|\.\d{1,18})$/.test(input)) return null
  try {
    const amount = parseUnits(input.startsWith('.') ? `0${input}` : input, 18)
    return amount > 0n && amount <= (1n << 256n) - 1n ? amount : null
  } catch {
    return null
  }
}

type TradePageProps = {
    walletAddress: string
}

function TradePage({ walletAddress }: TradePageProps) {
  // 거래 입력값 및 진행 상태
  const [buyAmount, setBuyAmount] = useState('')
  const [sellAmount, setSellAmount] = useState('')
  const [isLoading, setIsLoading] = useState(false)

  const [message, setMessage] = useState('')

  // 전송한 유동성 추가 트랜잭션의 해시를 보관해.
  const [transactionHash, setTransactionHash] = useState('')

  // 고정 수량으로 WEB/ETH 유동성 공급
  async function addLiquidity() {
    setMessage('')
    setTransactionHash('')

    // 사이트에 연결된 지갑 확인
    if (!walletAddress) {
      setMessage('먼저 오른쪽 위에서 지갑을 연결해 주세요.')
      return
    }

    const provider = window.ethereum

    if (!provider) {
      setMessage('메타마스크를 찾을 수 없어요.')
      return
    }

    setIsLoading(true)

    try {
      const walletClient = createWalletClient({
        chain: baseSepolia,
        transport: custom(provider),
      })

      const publicClient = createPublicClient({
        chain: baseSepolia,
        transport: http('https://sepolia.base.org'),
      })

      const chainId = await walletClient.getChainId()

      if (chainId !== baseSepolia.id) {
        setMessage('사이트에 연결된 네트워크를 Base Sepolia로 변경해 주세요.')
        return
      }

      const addresses = await walletClient.requestAddresses()
      const account = addresses[0]

      if (!account) {
        setMessage('연결된 지갑 계정을 찾을 수 없어요.')
        return
      }

      const tokenAmount = parseUnits('10', 18)

      const ethAmount = parseEther('0.00001')

      const tokenBalance = await publicClient.readContract({
        address: tokenAddress,
        abi: erc20Abi,
        functionName: 'balanceOf',
        args: [account],
      })

      if (tokenBalance < tokenAmount) {
        setMessage('연결된 지갑에 WEB 토큰이 10개 이상 필요해요.')
        return
      }

      const ethBalance = await publicClient.getBalance({
        address: account,
      })

      if (ethBalance <= ethAmount) {
        setMessage('유동성과 수수료에 사용할 테스트 ETH가 부족해요.')
        return
      }

      const allowance = await publicClient.readContract({
        address: tokenAddress,
        abi: erc20Abi,
        functionName: 'allowance',
        args: [account, routerAddress],
      })

      if (allowance < tokenAmount) {
        setMessage('메타마스크에서 WEB 사용 승인을 확인해 주세요.')

        const approveHash = await walletClient.writeContract({
          account,
          address: tokenAddress,
          abi: erc20Abi,
          functionName: 'approve',
          args: [routerAddress, tokenAmount],
        })

        setMessage('WEB 사용 승인이 처리되는 중이에요.')

        const approveReceipt = await publicClient.waitForTransactionReceipt({
          hash: approveHash,
          timeout: 120_000,
        })

        if (approveReceipt.status !== 'success') {
          setMessage('WEB 사용 승인에 실패했어요.')
          return
        }
      }

      const currentChainId = await walletClient.getChainId()
      const currentAccounts = await walletClient.getAddresses()

      if (
        currentChainId !== baseSepolia.id ||
        !currentAccounts[0] ||
        currentAccounts[0].toLowerCase() !== account.toLowerCase()
      ) {
        setMessage('지갑 계정 또는 네트워크가 변경됐어요. 다시 시도해 주세요.')
        return
      }

      const deadline = BigInt(Math.floor(Date.now() / 1000) + 20 * 60)

      const minTokenAmount = (tokenAmount * 99n) / 100n
      const minEthAmount = (ethAmount * 99n) / 100n

      setMessage('유동성 추가 가능 여부를 확인하고 있어요.')

      const { request } = await publicClient.simulateContract({
        account,
        address: routerAddress,
        abi: routerAbi,
        functionName: 'addLiquidityETH',
        args: [
          tokenAddress, // 유동성을 추가할 WEB 토큰
          tokenAmount, // 넣고 싶은 WEB 수량
          minTokenAmount, // 최소로 넣을 WEB 수량
          minEthAmount, // 최소로 넣을 ETH 수량
          account, // 유동성 공급의 대가로 받는 LP 토큰 수령자
          deadline, // 트랜잭션 유효 시간
        ],
        value: ethAmount, // 함께 보낼 ETH 수량
      })

      setMessage('메타마스크에서 유동성 추가를 승인해 주세요.')

      const hash = await walletClient.writeContract(request)

      setTransactionHash(hash)

      setMessage('트랜잭션이 전송됐어요. 처리를 기다리는 중이에요.')

      const receipt = await publicClient.waitForTransactionReceipt({
        hash,
        timeout: 120_000,
      })

      if (receipt.status !== 'success') {
        setMessage('유동성 추가에 실패했어요. BaseScan에서 확인해 주세요.')
        return
      }

      setMessage('WEB/ETH 유동성 추가가 완료됐어요!')
    } catch (error) {
      console.error('유동성 추가 오류:', error)

      setMessage(
        '유동성 추가 중 문제가 생겼어요. 트랜잭션을 보냈다면 BaseScan에서 결과를 먼저 확인해 주세요.',
      )
    } finally {
      setIsLoading(false)
    }
  }

  // ETH를 WEB으로 교환
  async function buyWebToken() {
    setMessage('')
    setTransactionHash('')

    // 사이트에 연결된 지갑 확인
    if (!walletAddress) {
      setMessage('먼저 오른쪽 위에서 지갑을 연결해 주세요.')
      return
    }

    const provider = window.ethereum

    if (!provider) {
      setMessage('메타마스크를 찾을 수 없어요.')
      return
    }

    setIsLoading(true)

    try {
      const walletClient = createWalletClient({
        chain: baseSepolia,
        transport: custom(provider),
      })

      const publicClient = createPublicClient({
        chain: baseSepolia,
        transport: http('https://sepolia.base.org'),
      })

      const chainId = await walletClient.getChainId()

      if (chainId !== baseSepolia.id) {
        setMessage('사이트에 연결된 네트워크를 Base Sepolia로 변경해 주세요.')
        return
      }

      const addresses = await walletClient.requestAddresses()
      const account = addresses[0]

      if (!account) {
        setMessage('연결된 지갑 계정을 찾을 수 없어요.')
        return
      }

      const ethAmount = parseTradeAmount(buyAmount)

      if (ethAmount === null) {
        setMessage('구매할 ETH 수량을 0보다 큰 숫자로 입력해 주세요. 소수점은 18자리까지 가능해요.')
        return
      }

      const path = [wethAddress, tokenAddress] as const

      setMessage('현재 풀에서 받을 수 있는 WEB 수량을 조회하고 있어요.')

      const amounts = await publicClient.readContract({
        address: routerAddress,
        abi: routerAbi,
        functionName: 'getAmountsOut',
        args: [ethAmount, path],
      })

      const expectedWebAmount = amounts[1]

      if (!expectedWebAmount || expectedWebAmount <= 0n) {
        setMessage('예상 WEB 수량을 계산하지 못했어요.')
        return
      }

      const minWebAmount = (expectedWebAmount * 99n) / 100n

      if (minWebAmount <= 0n) {
        setMessage('최소 수령량이 너무 작아요.')
        return
      }

      const deadline = BigInt(Math.floor(Date.now() / 1000) + 20 * 60)

      const currentChainId = await walletClient.getChainId()
      const currentAccounts = await walletClient.getAddresses()

      if (
        currentChainId !== baseSepolia.id ||
        !currentAccounts[0] ||
        currentAccounts[0].toLowerCase() !== account.toLowerCase()
      ) {
        setMessage('지갑 계정 또는 네트워크가 변경됐어요. 다시 시도해 주세요.')
        return
      }

      const { request } = await publicClient.simulateContract({
        account,
        address: routerAddress,
        abi: routerAbi,
        functionName: 'swapExactETHForTokens',
        args: [minWebAmount, path, account, deadline],
        value: ethAmount,
      })

      const expectedWeb = formatUnits(expectedWebAmount, 18)
      const minWeb = formatUnits(minWebAmount, 18)

      setMessage(
        `예상 수령량: ${expectedWeb} WEB / 최소 수령량: ${minWeb} WEB. 메타마스크에서 거래를 확인해 주세요.`,
      )

      const hash = await walletClient.writeContract(request)
      setTransactionHash(hash)

      setMessage('구매 트랜잭션이 전송됐어요. 처리를 기다리는 중이에요.')

      const receipt = await publicClient.waitForTransactionReceipt({
        hash,
        timeout: 120_000,
      })

      if (receipt.status !== 'success') {
        setMessage('거래가 실패했어요. BaseScan에서 확인해 주세요.')
        return
      }

      setMessage('WEB 구매가 완료됐어요! 지갑의 WEB 잔액을 확인해 주세요.')
    } catch (error) {
      console.error('WEB 구매 오류:', error)
      setMessage(
        '구매 중 문제가 생겼어요. 거래를 전송했다면 BaseScan에서 결과를 먼저 확인해 주세요.',
      )
    } finally {
      setIsLoading(false)
    }
  }

  // WEB 사용 승인 및 ETH 교환
  async function sellWebToken() {
    setMessage('')
    setTransactionHash('')

    // 사이트에 연결된 지갑 확인
    if (!walletAddress) {
      setMessage('먼저 오른쪽 위에서 지갑을 연결해 주세요.')
      return
    }

    const provider = window.ethereum

    if (!provider) {
      setMessage('메타마스크를 찾을 수 없어요.')
      return
    }

    setIsLoading(true)

    try {
      const walletClient = createWalletClient({
        chain: baseSepolia,
        transport: custom(provider),
      })

      const publicClient = createPublicClient({
        chain: baseSepolia,
        transport: http('https://sepolia.base.org'),
      })

      const chainId = await walletClient.getChainId()

      if (chainId !== baseSepolia.id) {
        setMessage('사이트에 연결된 네트워크를 Base Sepolia로 변경해 주세요.')
        return
      }

      const addresses = await walletClient.requestAddresses()
      const account = addresses[0]

      if (!account) {
        setMessage('연결된 지갑 계정을 찾을 수 없어요.')
        return
      }

      const tokenAmount = parseTradeAmount(sellAmount)

      if (tokenAmount === null) {
        setMessage('판매할 WEB 수량을 0보다 큰 숫자로 입력해 주세요. 소수점은 18자리까지 가능해요.')
        return
      }

      const tokenBalance = await publicClient.readContract({
        address: tokenAddress,
        abi: erc20Abi,
        functionName: 'balanceOf',
        args: [account],
      })

      if (tokenBalance < tokenAmount) {
        setMessage('판매할 WEB 수량이 지갑 잔액보다 많아요.')
        return
      }

      const allowance = await publicClient.readContract({
        address: tokenAddress,
        abi: erc20Abi,
        functionName: 'allowance',
        args: [account, routerAddress],
      })

      if (allowance < tokenAmount) {
        setMessage('메타마스크에서 WEB 사용 승인을 확인해 주세요.')

        const approveHash = await walletClient.writeContract({
          account,
          address: tokenAddress,
          abi: erc20Abi,
          functionName: 'approve',
          args: [routerAddress, tokenAmount],
        })

        setMessage('WEB 사용 승인이 처리되는 중이에요.')

        const approveReceipt = await publicClient.waitForTransactionReceipt({
          hash: approveHash,
          timeout: 120_000,
        })

        if (approveReceipt.status !== 'success') {
          setMessage('WEB 사용 승인에 실패했어요.')
          return
        }
      }

      const currentChainId = await walletClient.getChainId()
      const currentAccounts = await walletClient.getAddresses()

      if (
        currentChainId !== baseSepolia.id ||
        !currentAccounts[0] ||
        currentAccounts[0].toLowerCase() !== account.toLowerCase()
      ) {
        setMessage('지갑 계정 또는 네트워크가 변경됐어요. 다시 시도해 주세요.')
        return
      }

      const path = [tokenAddress, wethAddress] as const

      setMessage('현재 풀에서 받을 수 있는 ETH 수량을 조회하고 있어요.')

      const amounts = await publicClient.readContract({
        address: routerAddress,
        abi: routerAbi,
        functionName: 'getAmountsOut',
        args: [tokenAmount, path],
      })

      const expectedEthAmount = amounts[1]

      if (!expectedEthAmount || expectedEthAmount <= 0n) {
        setMessage('예상 ETH 수량을 계산하지 못했어요.')
        return
      }

      const minEthAmount = (expectedEthAmount * 99n) / 100n

      if (minEthAmount <= 0n) {
        setMessage('최소 수령량이 너무 작아요.')
        return
      }

      const deadline = BigInt(Math.floor(Date.now() / 1000) + 20 * 60)

      const { request } = await publicClient.simulateContract({
        account,
        address: routerAddress,
        abi: routerAbi,
        functionName: 'swapExactTokensForETH',
        args: [
          tokenAmount,
          minEthAmount,
          path,
          account,
          deadline,
        ],
      })

      const expectedEth = formatUnits(expectedEthAmount, 18)
      const minEth = formatUnits(minEthAmount, 18)

      setMessage(
        `예상 수령량: ${expectedEth} ETH / 최소 수령량: ${minEth} ETH. 메타마스크에서 거래를 확인해 주세요.`,
      )

      const hash = await walletClient.writeContract(request)
      setTransactionHash(hash)

      setMessage('판매 트랜잭션이 전송됐어요. 처리를 기다리는 중이에요.')

      const receipt = await publicClient.waitForTransactionReceipt({
        hash,
        timeout: 120_000,
      })

      if (receipt.status !== 'success') {
        setMessage('판매가 실패했어요. BaseScan에서 확인해 주세요.')
        return
      }

      setMessage('WEB 판매가 완료됐어요! 지갑의 잔액을 확인해 주세요.')
    } catch (error) {
      console.error('WEB 판매 오류:', error)
      setMessage(
        '판매 중 문제가 생겼어요. 거래를 전송했다면 BaseScan에서 결과를 먼저 확인해 주세요.',
      )
    } finally {
      setIsLoading(false)
    }
  }

    return (
    <section className="page trade-page">
      <span className="badge">TRADE</span>
      <h1>토큰 거래</h1>

      <p className="description">
        WEB과 ETH를 교환하고 유동성을 공급해 보세요.
      </p>

      <div className="trade-grid">
        {/* 토큰 교환 */}
        <div className="card form-card trade-card">
          <div className="trade-card-header">
            <div>
              <span className="trade-card-label">SWAP</span>
              <h2>토큰 교환</h2>
            </div>

            <span className="network-label">Base Sepolia</span>
          </div>

          <p className="trade-card-description">
            ETH와 WEB을 서로 교환할 수 있어요.
          </p>

          <div className="trade-section">
            <label htmlFor="buyAmount">WEB 구매</label>
            <p className="trade-help">사용할 ETH 수량을 입력해 주세요.</p>

            <div className="amount-field">
              <input
                id="buyAmount"
                type="text"
                inputMode="decimal"
                value={buyAmount}
                onChange={(event) => setBuyAmount(event.target.value)}
                placeholder="0.000001"
                disabled={isLoading}
              />
              <span>ETH</span>
            </div>

            <button
              className="primary-button trade-action"
              type="button"
              onClick={buyWebToken}
              disabled={isLoading}
            >
              {isLoading ? '처리 중...' : 'WEB 구매하기'}
            </button>
          </div>

          <div className="trade-divider" />

          <div className="trade-section">
            <label htmlFor="sellAmount">WEB 판매</label>
            <p className="trade-help">판매할 WEB 수량을 입력해 주세요.</p>

            <div className="amount-field">
              <input
                id="sellAmount"
                type="text"
                inputMode="decimal"
                value={sellAmount}
                onChange={(event) => setSellAmount(event.target.value)}
                placeholder="0.5"
                disabled={isLoading}
              />
              <span>WEB</span>
            </div>

            <button
              className="secondary-button trade-action"
              type="button"
              onClick={sellWebToken}
              disabled={isLoading}
            >
              {isLoading ? '처리 중...' : 'WEB 판매하기'}
            </button>
          </div>
        </div>

        {/* 유동성 공급 */}
        <div className="card form-card liquidity-card">
          <div className="trade-card-header">
            <div>
              <span className="trade-card-label">LIQUIDITY</span>
              <h2>유동성 공급</h2>
            </div>
          </div>

          <p className="trade-card-description">
            WEB과 ETH를 풀에 넣어 토큰 교환이 가능하도록 해요.
          </p>

          <div className="liquidity-details">
            <div>
              <span>토큰</span>
              <strong>WEB</strong>
            </div>
            <div>
              <span>공급할 WEB</span>
              <strong>10 WEB</strong>
            </div>
            <div>
              <span>공급할 ETH</span>
              <strong>0.00001 ETH</strong>
            </div>
            <div>
              <span>네트워크</span>
              <strong>Base Sepolia</strong>
            </div>
          </div>

          <p className="trade-help">
            현재 유동성 공급 수량은 테스트를 위해 고정되어 있어요.
          </p>

          <button
            className="primary-button trade-action"
            type="button"
            onClick={addLiquidity}
            disabled={isLoading}
          >
            {isLoading ? '처리 중...' : '유동성 추가하기'}
          </button>
        </div>
      </div>

      {/* 트랜잭션 진행 상태 */}
      {(message || transactionHash) && (
        <div className="trade-status" role="status" aria-live="polite">
          {message && <p>{message}</p>}

          {transactionHash && (
            <a
              href={`https://sepolia.basescan.org/tx/${transactionHash}`}
              target="_blank"
              rel="noreferrer"
            >
              BaseScan에서 트랜잭션 확인 →
            </a>
          )}
        </div>
      )}
    </section>
  )
}

export default TradePage