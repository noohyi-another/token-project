import { useState } from 'react'
import {
  createPublicClient,
  createWalletClient,
  custom,
  formatUnits,
  http,
  parseAbi,
  parseEventLogs,
  parseUnits,
} from 'viem'
import 'viem/window'
import { baseSepolia } from 'viem/chains'

import {
  tokenFactoryAbi,
  tokenFactoryAddress,
} from '../contracts/tokenFactory'

import { API_BASE_URL } from '../lib/api'

// Base Sepolia Uniswap V2 Router
const routerAddress = '0x1689E7B1F10000AE47eBfE339a4f69dECd19F602'

// 토큰 잔액과 사용 승인 조회
const erc20Abi = parseAbi([
  'function balanceOf(address account) view returns (uint256)',
  'function allowance(address owner, address spender) view returns (uint256)',
  'function approve(address spender, uint256 value) returns (bool)',
])

// ETH와 토큰을 풀에 공급
const routerAbi = parseAbi([
  'function addLiquidityETH(address token, uint256 amountTokenDesired, uint256 amountTokenMin, uint256 amountETHMin, address to, uint256 deadline) payable returns (uint256 amountToken, uint256 amountETH, uint256 liquidity)',
])

const publicClient = createPublicClient({
  chain: baseSepolia,
  transport: http('https://sepolia.base.org'),
})


// MetaMask 토큰 추가 요청 (거절해도 생성이나 거래 결과에는 영향 없음)
async function watchToken(address: `0x${string}`, symbol: string, decimals: number, force = false) {
  try {
  const provider = window.ethereum
  if (!provider) return false
  const client = createWalletClient({ chain: baseSepolia, transport: custom(provider) })
  const accounts = await client.getAddresses()
  if (!accounts[0] || await client.getChainId() !== baseSepolia.id) return false
  const key = `watched-token:84532:${accounts[0].toLowerCase()}:${address.toLowerCase()}`
  if (!force && sessionStorage.getItem(key) === 'true') return true
    const added = await client.watchAsset({ type: 'ERC20', options: { address, symbol, decimals } })
    if (added) sessionStorage.setItem(key, 'true')
    return added
  } catch (error) {
    console.error('MetaMask 토큰 추가 오류:', error)
    return false
  }
}

type CreatePageProps = {
  walletAddress: string
}

type PendingLiquidity = {
  tokenAddress: `0x${string}`
  account: `0x${string}`
  tokenAmount: bigint
  ethAmount: bigint
  symbol: string
}

// 입력값을 최소 단위로 변환
function parsePositiveAmount(value: string, decimals: number): bigint | null {
  const input = value.trim()

  if (!/^(?:\d+(?:\.\d+)?|\.\d+)$/.test(input)) {
    return null
  }

  const decimalPart = input.split('.')[1] ?? ''

  if (decimalPart.length > decimals) {
    return null
  }

  try {
    const normalized = input.startsWith('.') ? `0${input}` : input
    const amount = parseUnits(normalized, decimals)
    const maxUint256 = (1n << 256n) - 1n

    if (amount <= 0n || amount > maxUint256) {
      return null
    }

    return amount
  } catch {
    return null
  }
}

function CreatePage({ walletAddress }: CreatePageProps) {
  const [tokenName, setTokenName] = useState('')
  const [tokenSymbol, setTokenSymbol] = useState('')
  const [initialSupply, setInitialSupply] = useState('')
  const [liquidityToken, setLiquidityToken] = useState('')
  const [liquidityEth, setLiquidityEth] = useState('')

  const [isWorking, setIsWorking] = useState(false)
  const [message, setMessage] = useState('')
  const [registrationMessage, setRegistrationMessage] = useState('')

  const [creationHash, setCreationHash] = useState('')
  const [approvalHash, setApprovalHash] = useState('')
  const [liquidityHash, setLiquidityHash] = useState('')
  const [createdTokenAddress, setCreatedTokenAddress] = useState<`0x${string}` | ''>('')
  const [createdSymbol, setCreatedSymbol] = useState('')
  const [walletNotice, setWalletNotice] = useState('')

  // 유동성 공급 실패 시 재시도할 정보
  const [pendingLiquidity, setPendingLiquidity] =
    useState<PendingLiquidity | null>(null)

  // 입력한 유동성 비율로 초기 가격 계산
  const parsedTokenAmount = parsePositiveAmount(liquidityToken, 18)
  const parsedEthAmount = parsePositiveAmount(liquidityEth, 18)

  let initialPrice = ''

  if (parsedTokenAmount && parsedEthAmount) {
    // ETH의 최소 단위를 사용해 토큰 1개당 가격 계산
    const priceInWei = (parsedEthAmount * 10n ** 18n) / parsedTokenAmount
    initialPrice = priceInWei > 0n ? formatUnits(priceInWei, 18) : ''
  }

  // 연결된 지갑 계정과 네트워크 확인
  async function getWallet() {
    if (!walletAddress) {
      throw new Error('먼저 오른쪽 위에서 지갑을 연결해 주세요.')
    }

    const provider = window.ethereum

    if (!provider) {
      throw new Error('메타마스크를 찾을 수 없어요.')
    }

    const walletClient = createWalletClient({
      chain: baseSepolia,
      transport: custom(provider),
    })

    const chainId = await walletClient.getChainId()
    const addresses = await walletClient.getAddresses()
    const account = addresses[0]

    if (chainId !== baseSepolia.id) {
      throw new Error('메타마스크 네트워크를 Base Sepolia로 변경해 주세요.')
    }

    if (!account || account.toLowerCase() !== walletAddress.toLowerCase()) {
      throw new Error('지갑 계정이 변경됐어요. 지갑을 다시 연결해 주세요.')
    }

    return { walletClient, account }
  }

  // 생성된 토큰의 초기 유동성 공급
  async function supplyLiquidity(details: PendingLiquidity) {
    const { walletClient, account } = await getWallet()

    if (account.toLowerCase() !== details.account.toLowerCase()) {
      throw new Error('토큰을 생성한 지갑 계정으로 다시 연결해 주세요.')
    }

    const tokenBalance = await publicClient.readContract({
      address: details.tokenAddress,
      abi: erc20Abi,
      functionName: 'balanceOf',
      args: [account],
    })

    if (tokenBalance < details.tokenAmount) {
      throw new Error('유동성으로 공급할 토큰 잔액이 부족해요.')
    }

    const ethBalance = await publicClient.getBalance({ address: account })

    if (ethBalance <= details.ethAmount) {
      throw new Error('유동성과 거래 수수료에 사용할 테스트 ETH가 부족해요.')
    }

    const allowance = await publicClient.readContract({
      address: details.tokenAddress,
      abi: erc20Abi,
      functionName: 'allowance',
      args: [account, routerAddress],
    })

    if (allowance < details.tokenAmount) {
      setMessage(`메타마스크에서 ${details.symbol} 사용을 승인해 주세요.`)

      const hash = await walletClient.writeContract({
        account,
        address: details.tokenAddress,
        abi: erc20Abi,
        functionName: 'approve',
        args: [routerAddress, details.tokenAmount],
      })

      setApprovalHash(hash)
      setMessage('토큰 사용 승인이 처리되는 중이에요.')

      const approvalReceipt = await publicClient.waitForTransactionReceipt({
        hash,
        timeout: 120_000,
      })

      if (approvalReceipt.status !== 'success') {
        throw new Error('토큰 사용 승인 트랜잭션이 실패했어요.')
      }
    }

    // 승인 대기 중 계정이나 네트워크가 바뀌었는지 확인
    const currentChainId = await walletClient.getChainId()
    const currentAccounts = await walletClient.getAddresses()

    if (
      currentChainId !== baseSepolia.id ||
      !currentAccounts[0] ||
      currentAccounts[0].toLowerCase() !== account.toLowerCase()
    ) {
      throw new Error('지갑 계정 또는 네트워크가 변경됐어요.')
    }

    const deadline = BigInt(Math.floor(Date.now() / 1000) + 20 * 60)

    // 입력량의 99%를 최소 공급량으로 설정
    const minTokenAmount = (details.tokenAmount * 99n) / 100n
    const minEthAmount = (details.ethAmount * 99n) / 100n

    if (minTokenAmount <= 0n || minEthAmount <= 0n) {
      throw new Error('유동성 수량이 너무 작아요.')
    }

    setMessage('유동성 공급 가능 여부를 확인하고 있어요.')

    const { request } = await publicClient.simulateContract({
      account,
      address: routerAddress,
      abi: routerAbi,
      functionName: 'addLiquidityETH',
      args: [
        details.tokenAddress,
        details.tokenAmount,
        minTokenAmount,
        minEthAmount,
        account,
        deadline,
      ],
      value: details.ethAmount,
    })

    setMessage('메타마스크에서 초기 유동성 공급을 승인해 주세요.')

    const hash = await walletClient.writeContract(request)
    setLiquidityHash(hash)

    setMessage('유동성 공급 트랜잭션이 처리되는 중이에요.')

    const receipt = await publicClient.waitForTransactionReceipt({
      hash,
      timeout: 120_000,
    })

    if (receipt.status !== 'success') {
      throw new Error('유동성 공급 트랜잭션이 실패했어요.')
    }

    setPendingLiquidity(null)
    setMessage('토큰 생성과 초기 유동성 공급이 완료됐어요!')
  }

  // 생성 트랜잭션 해시로 DB 등록 요청
  async function registerToken(hash: `0x${string}`) {
    try {
      const response = await fetch(`${API_BASE_URL}/api/tokens`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ transactionHash: hash }),
      })

      if (!response.ok) {
        throw new Error('토큰 목록 등록 실패')
      }

      setRegistrationMessage('토큰 목록에 등록됐어요.')
    } catch (error) {
      console.error('토큰 목록 등록 오류:', error)

      setRegistrationMessage(
        '토큰은 생성됐지만 목록 등록에 실패했어요. 생성 트랜잭션 해시를 보관해 주세요.',
      )
    }
  }

  // 토큰 생성 후 목록 등록과 초기 유동성 공급 진행
  async function createToken() {
    setMessage('')
    setRegistrationMessage('')
    setCreationHash('')
    setApprovalHash('')
    setLiquidityHash('')
    setCreatedTokenAddress('')
    setCreatedSymbol('')
    setWalletNotice('')
    setPendingLiquidity(null)

    const name = tokenName.trim()
    const symbol = tokenSymbol.trim()
    const supply = initialSupply.trim()

    if (!walletAddress) {
      setMessage('먼저 오른쪽 위에서 지갑을 연결해 주세요.')
      return
    }

    if (!name || !symbol) {
      setMessage('토큰 이름과 심볼을 입력해 주세요.')
      return
    }

    // 초기 발행량은 1 이상의 정수로 제한
    if (!/^[0-9]+$/.test(supply) || BigInt(supply) <= 0n) {
      setMessage('초기 발행량을 1 이상의 정수로 입력해 주세요.')
      return
    }

    const supplyAmount = parsePositiveAmount(supply, 18)
    const tokenAmount = parsePositiveAmount(liquidityToken, 18)
    const ethAmount = parsePositiveAmount(liquidityEth, 18)

    if (!supplyAmount) {
      setMessage('초기 발행량이 너무 커요. 더 작은 값을 입력해 주세요.')
      return
    }

    if (!tokenAmount) {
      setMessage('유동성 토큰 수량을 0보다 큰 숫자로 입력해 주세요.')
      return
    }

    if (!ethAmount) {
      setMessage('유동성 ETH 수량을 0보다 큰 숫자로 입력해 주세요.')
      return
    }

    if (tokenAmount > supplyAmount) {
      setMessage('유동성 토큰 수량은 초기 발행량보다 클 수 없어요.')
      return
    }

    if ((tokenAmount * 99n) / 100n <= 0n || (ethAmount * 99n) / 100n <= 0n) {
      setMessage('유동성 수량이 너무 작아요.')
      return
    }

    setIsWorking(true)

    try {
      const { walletClient, account } = await getWallet()

      const ethBalance = await publicClient.getBalance({ address: account })

      if (ethBalance <= ethAmount) {
        throw new Error('유동성과 거래 수수료에 사용할 테스트 ETH가 부족해요.')
      }

      setMessage('토큰 생성 가능 여부를 확인하고 있어요.')

      const { request } = await publicClient.simulateContract({
        account,
        address: tokenFactoryAddress,
        abi: tokenFactoryAbi,
        functionName: 'createToken',
        args: [name, symbol, supplyAmount],
      })

      setMessage('메타마스크에서 토큰 생성을 승인해 주세요.')

      const hash = await walletClient.writeContract(request)
      setCreationHash(hash)

      setMessage('토큰 생성 트랜잭션이 처리되는 중이에요.')

      const receipt = await publicClient.waitForTransactionReceipt({
        hash,
        timeout: 120_000,
      })

      if (receipt.status !== 'success') {
        throw new Error('토큰 생성 트랜잭션이 실패했어요.')
      }

      // Factory가 발생시킨 토큰 생성 이벤트 확인
      const factoryLogs = receipt.logs.filter(
        (log) =>
          log.address.toLowerCase() === tokenFactoryAddress.toLowerCase(),
      )

      const events = parseEventLogs({
        abi: tokenFactoryAbi,
        eventName: 'TokenCreated',
        logs: factoryLogs,
      })

      const tokenAddress = events[0]?.args.tokenAddress

      if (!tokenAddress) {
        setMessage(
          '트랜잭션은 성공했지만 토큰 주소를 찾지 못했어요. BaseScan에서 확인해 주세요.',
        )
        return
      }

      setCreatedTokenAddress(tokenAddress)
      setCreatedSymbol(symbol)

      const details: PendingLiquidity = {
        tokenAddress,
        account,
        tokenAmount,
        ethAmount,
        symbol,
      }

      setPendingLiquidity(details)

      setMessage('토큰이 생성됐어요. 목록 등록을 확인하고 있어요.')
      await registerToken(hash)

      try {
        await supplyLiquidity(details)
        const added = await watchToken(tokenAddress, symbol, 18)
        setWalletNotice(added ? 'MetaMask 토큰 추가 요청이 완료됐어요.' : 'MetaMask에 추가하지 못했어요. 아래 버튼으로 다시 요청할 수 있어요.')
      } catch (error) {
        console.error('초기 유동성 공급 오류:', error)

        setMessage(
          '토큰은 생성됐지만 유동성 공급을 완료하지 못했어요. 전송된 트랜잭션의 결과를 확인한 뒤 재시도해 주세요.',
        )
      }
    } catch (error) {
      console.error('토큰 생성 오류:', error)

      setMessage(
        '토큰 생성 중 문제가 생겼어요. 트랜잭션을 전송했다면 BaseScan에서 결과를 먼저 확인해 주세요.',
      )
    } finally {
      setIsWorking(false)
    }
  }

  // 생성된 토큰의 유동성 공급 재시도
  async function retryLiquidity() {
    if (!pendingLiquidity) return

    setMessage('')
    setIsWorking(true)

    try {
      // 이미 전송된 유동성 트랜잭션의 결과를 먼저 확인
      if (liquidityHash) {
        const receipt = await publicClient.getTransactionReceipt({
          hash: liquidityHash as `0x${string}`,
        })

        if (receipt.status === 'success') {
          setPendingLiquidity(null)
          setMessage('이전 유동성 공급이 이미 완료됐어요!')
          return
        }
      }

      await supplyLiquidity(pendingLiquidity)
      const added = await watchToken(pendingLiquidity.tokenAddress, pendingLiquidity.symbol, 18)
      setWalletNotice(added ? 'MetaMask 토큰 추가 요청이 완료됐어요.' : 'MetaMask에 추가하지 못했어요. 아래 버튼으로 다시 요청할 수 있어요.')
    } catch (error) {
      console.error('유동성 공급 재시도 오류:', error)

      setMessage(
        '유동성 공급을 완료하지 못했어요. 전송된 트랜잭션과 지갑 상태를 확인해 주세요.',
      )
    } finally {
      setIsWorking(false)
    }
  }

  return (
    <section className="page">
      <span className="badge">CREATE</span>
      <h1>토큰 생성</h1>

      <p className="description">
        토큰을 생성하고 초기 유동성을 공급해 거래를 시작해 보세요.
      </p>

      <div className="create-grid">
      <div className="card form-card create-form">
        <label htmlFor="tokenName">토큰 이름</label>
        <input
          id="tokenName"
          value={tokenName}
          onChange={(event) => setTokenName(event.target.value)}
          placeholder="예: My Token"
          disabled={isWorking}
        />

        <label htmlFor="tokenSymbol">토큰 심볼</label>
        <input
          id="tokenSymbol"
          value={tokenSymbol}
          onChange={(event) => setTokenSymbol(event.target.value)}
          placeholder="예: MTK"
          disabled={isWorking}
        />

        <label htmlFor="initialSupply">초기 발행량</label>
        <input
          id="initialSupply"
          type="text"
          inputMode="numeric"
          value={initialSupply}
          onChange={(event) => setInitialSupply(event.target.value)}
          placeholder="예: 1000"
          disabled={isWorking}
        />

        <label htmlFor="liquidityToken">초기 유동성 토큰 수량</label>
        <input
          id="liquidityToken"
          type="text"
          inputMode="decimal"
          value={liquidityToken}
          onChange={(event) => setLiquidityToken(event.target.value)}
          placeholder="예: 10"
          disabled={isWorking}
        />

        <label htmlFor="liquidityEth">초기 유동성 ETH 수량</label>
        <input
          id="liquidityEth"
          type="text"
          inputMode="decimal"
          value={liquidityEth}
          onChange={(event) => setLiquidityEth(event.target.value)}
          placeholder="예: 0.00001"
          disabled={isWorking}
        />

        {initialPrice && (
          <p>
            입력 비율 기준 예상 가격: 1 {tokenSymbol.trim() || '토큰'} ≈ {initialPrice} ETH
          </p>
        )}

        <p className="trade-help">
          입력한 토큰과 ETH는 유동성 풀에 공급돼요.
          네트워크 수수료를 위한 ETH도 별도로 필요해요.
        </p>

        <button
          className="primary-button"
          type="button"
          onClick={createToken}
          disabled={isWorking || pendingLiquidity !== null}
        >
          {isWorking ? '처리 중...' : '토큰 생성 및 유동성 공급'}
        </button>

        {pendingLiquidity && (
          <button
            className="secondary-button"
            type="button"
            onClick={retryLiquidity}
            disabled={isWorking}
          >
            유동성 공급 재시도
          </button>
        )}

      </div>
      <div className="create-side">
      <div className="card create-status" role="status" aria-live="polite">
        <span className="trade-card-label">PROGRESS</span>
        <h2>진행 상황</h2>
        {!message && !registrationMessage && <p>토큰을 생성하면 진행 상황이 여기에 표시돼요.</p>}
        <div>
          {message && <p>{message}</p>}
          {registrationMessage && <p>{registrationMessage}</p>}
        </div>

        {creationHash && (
          <p>
            <a
              href={`https://sepolia.basescan.org/tx/${creationHash}`}
              target="_blank"
              rel="noreferrer"
            >
              토큰 생성 트랜잭션 확인
            </a>
          </p>
        )}

        {approvalHash && (
          <p>
            <a
              href={`https://sepolia.basescan.org/tx/${approvalHash}`}
              target="_blank"
              rel="noreferrer"
            >
              토큰 사용 승인 트랜잭션 확인
            </a>
          </p>
        )}

        {liquidityHash && (
          <p>
            <a
              href={`https://sepolia.basescan.org/tx/${liquidityHash}`}
              target="_blank"
              rel="noreferrer"
            >
              유동성 공급 트랜잭션 확인
            </a>
          </p>
        )}

        {createdTokenAddress && (
          <button className="secondary-button" type="button" disabled={isWorking} onClick={async () => {
            const added = await watchToken(createdTokenAddress, createdSymbol, 18, true)
            setWalletNotice(added ? 'MetaMask 토큰 추가 요청이 완료됐어요.' : 'MetaMask 토큰 추가가 취소되었거나 실패했어요.')
          }}>MetaMask에 토큰 추가</button>
        )}
        {walletNotice && <p>{walletNotice}</p>}
        {createdTokenAddress && (
          <p>
            생성된 토큰 주소:
            <br />
            <a
              href={`https://sepolia.basescan.org/token/${createdTokenAddress}`}
              target="_blank"
              rel="noreferrer"
            >
              {createdTokenAddress}
            </a>
          </p>
        )}
      </div>

      <div className="card create-guide">
        <span className="trade-card-label">TOKEN GUIDE</span>
        <h2>토큰 발행 안내</h2>

        <div className="guide-item">
          <h3>초기 발행량</h3>
          <p>
            토큰이 생성될 때 발행되는 전체 수량이에요.
            생성 후에는 토큰을 추가로 발행할 수 없어요.
          </p>
        </div>

        <div className="guide-item">
          <h3>초기 유동성</h3>
          <p>
            발행한 토큰의 일부와 테스트 ETH를 유동성 풀에 공급해요.
            풀에 공급된 자산을 통해 토큰을 거래할 수 있어요.
          </p>
        </div>

        <div className="guide-item">
          <h3>초기 가격</h3>
          <p>
            새로 생성되는 풀에서는 공급하는 토큰과 ETH의 비율로
            초기 가격이 결정돼요.
          </p>
        </div>

        <div className="guide-item">
          <h3>네트워크 수수료</h3>
          <p>
            토큰 생성, 토큰 사용 승인, 유동성 공급에는
            테스트 ETH가 수수료로 필요해요.
          </p>
        </div>
      </div>
      </div>
      </div>
    </section>
  )
}

export default CreatePage