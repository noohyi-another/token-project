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

// Base Sepolia에 배포된 Uniswap V2 Router 주소.
// Router를 통해 유동성 추가와 토큰 교환을 요청할 수 있어.
const routerAddress = '0x1689E7B1F10000AE47eBfE339a4f69dECd19F602'

// 우리가 직접 생성한 WEB 토큰 컨트랙트 주소.
const tokenAddress = '0x2a751ca36e37cf97599d6f7e986cca27638098e7'

// Base Sepolia의 WETH 주소.
// ETH를 WEB로 바꿀 때 Router가 해당 경로 사용.
const wethAddress = '0x4200000000000000000000000000000000000006'

// WEB 토큰 컨트랙트에서 사용할 함수들.
// ABI는 어떤 함수를 어떤 형식으로 호출할지 알려주는 설명서야.
const erc20Abi = parseAbi([
  // 특정 지갑이 가진 토큰 잔액을 조회해.
  'function balanceOf(address account) view returns (uint256)',

  // owner가 spender에게 사용하도록 허용한 토큰 수량을 조회해.
  'function allowance(address owner, address spender) view returns (uint256)',

  // spender가 지정한 수량만큼 토큰을 사용할 수 있도록 허용해.
  'function approve(address spender, uint256 value) returns (bool)',
])

// Router에서 유동성을 추가할 때 사용할 함수.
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

function TradePage() {
  // 처리가 진행되는 동안 버튼을 중복으로 누르지 못하게 해.
  const [isLoading, setIsLoading] = useState(false)

  // 현재 진행 상태나 오류 내용을 화면에 표시해.
  const [message, setMessage] = useState('')

  // 전송한 유동성 추가 트랜잭션의 해시를 보관해.
  const [transactionHash, setTransactionHash] = useState('')

  async function addLiquidity() {
    // 이전 실행 결과를 지우고 새로 시작해.
    setMessage('')
    setTransactionHash('')

    // 메타마스크가 브라우저에 제공하는 지갑 연결 객체.
    const provider = window.ethereum

    if (!provider) {
      setMessage('메타마스크를 찾을 수 없어요.')
      return
    }

    setIsLoading(true)

    try {
      // walletClient: 메타마스크를 통해 사용자 승인과 트랜잭션 전송을 담당해.
      const walletClient = createWalletClient({
        chain: baseSepolia,
        transport: custom(provider),
      })

      // publicClient: 블록체인 정보 조회와 트랜잭션 결과 확인을 담당해.
      const publicClient = createPublicClient({
        chain: baseSepolia,
        transport: http('https://sepolia.base.org'),
      })

      // 사이트에 연결된 지갑의 네트워크가 Base Sepolia인지 확인해.
      const chainId = await walletClient.getChainId()

      if (chainId !== baseSepolia.id) {
        setMessage('사이트에 연결된 네트워크를 Base Sepolia로 변경해 주세요.')
        return
      }

      // 메타마스크에 계정 연결을 요청해.
      // 이미 연결되어 있으면 별도의 연결 팝업이 생략될 수 있어.
      const addresses = await walletClient.requestAddresses()
      const account = addresses[0]

      if (!account) {
        setMessage('연결된 지갑 계정을 찾을 수 없어요.')
        return
      }

      // 테스트에 사용할 수량.
      // WEB은 소수점이 18자리이므로 최소 단위로 변환해.
      const tokenAmount = parseUnits('10', 18)

      // ETH도 최소 단위인 wei로 변환해.
      const ethAmount = parseEther('0.00001')

      // 연결한 계정이 WEB을 충분히 가지고 있는지 확인해.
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

      // 유동성에 넣을 ETH가 있는지 확인해.
      // 실제 수수료가 충분한지는 트랜잭션 요청 시에도 확인해야 해.
      const ethBalance = await publicClient.getBalance({
        address: account,
      })

      if (ethBalance <= ethAmount) {
        setMessage('유동성과 수수료에 사용할 테스트 ETH가 부족해요.')
        return
      }

      // Router가 현재 내 WEB을 얼마나 사용할 수 있는지 확인해.
      const allowance = await publicClient.readContract({
        address: tokenAddress,
        abi: erc20Abi,
        functionName: 'allowance',
        args: [account, routerAddress],
      })

      // Router에 허용된 수량이 부족할 때만 승인 트랜잭션을 보내.
      if (allowance < tokenAmount) {
        setMessage('메타마스크에서 WEB 사용 승인을 확인해 주세요.')

        // Router가 WEB 10개까지 사용하도록 승인해.
        // 이때 메타마스크에서 사용자의 확인이 필요해.
        const approveHash = await walletClient.writeContract({
          account,
          address: tokenAddress,
          abi: erc20Abi,
          functionName: 'approve',
          args: [routerAddress, tokenAmount],
        })

        setMessage('WEB 사용 승인이 처리되는 중이에요.')

        // 승인이 블록체인에 기록될 때까지 기다려.
        const approveReceipt = await publicClient.waitForTransactionReceipt({
          hash: approveHash,
          timeout: 120_000,
        })

        if (approveReceipt.status !== 'success') {
          setMessage('WEB 사용 승인에 실패했어요.')
          return
        }
      }

      // 승인 대기 중에 네트워크나 계정이 바뀌었을 수 있으므로 다시 확인해.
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

      // 트랜잭션의 유효 시간을 현재부터 20분으로 설정해.
      const deadline = BigInt(Math.floor(Date.now() / 1000) + 20 * 60)

      // 기존 풀의 비율이 예상과 다를 때를 대비한 최소 사용량이야.
      // 각각 요청 수량의 99%보다 적게 사용해야 한다면 실행을 막아.
      const minTokenAmount = (tokenAmount * 99n) / 100n
      const minEthAmount = (ethAmount * 99n) / 100n

      setMessage('유동성 추가 가능 여부를 확인하고 있어요.')

      // 실제 전송 전에 같은 조건으로 실행을 시뮬레이션해.
      // 성공하면 전송에 사용할 요청 정보를 받아와.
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

      // 메타마스크에서 사용자가 확인하면 트랜잭션을 전송해.
      const hash = await walletClient.writeContract(request)

      // 결과를 BaseScan에서 볼 수 있도록 해시를 저장해.
      setTransactionHash(hash)

      setMessage('트랜잭션이 전송됐어요. 처리를 기다리는 중이에요.')

      // 전송된 트랜잭션이 블록체인에서 처리될 때까지 기다려.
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
      // 자세한 오류는 브라우저 개발자 도구의 콘솔에서 확인해.
      console.error('유동성 추가 오류:', error)

      setMessage(
        '유동성 추가 중 문제가 생겼어요. 트랜잭션을 보냈다면 BaseScan에서 결과를 먼저 확인해 주세요.',
      )
    } finally {
      // 성공, 실패, 중간 return 어떤 경우든 버튼을 다시 사용할 수 있게 해.
      setIsLoading(false)
    }
  }

    async function buyWebToken() {
    setMessage('')
    setTransactionHash('')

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

      // 사이트에 연결된 네트워크를 확인해.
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

      // 이번 테스트에서 사용할 ETH 수량.
      const ethAmount = parseEther('0.000001')

      // ETH는 Router 내부에서 WETH로 감싼 뒤 WEB으로 교환돼.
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

      // 조회 후 가격이 바뀌더라도 예상 수량의 99% 이상은 받아야 해.
      const minWebAmount = (expectedWebAmount * 99n) / 100n

      if (minWebAmount <= 0n) {
        setMessage('최소 수령량이 너무 작아요.')
        return
      }

      const deadline = BigInt(Math.floor(Date.now() / 1000) + 20 * 60)

      // 전송 전에 계정과 네트워크를 다시 확인해.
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

      // 실제 전송 전 거래가 가능한지 시뮬레이션해.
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

  async function sellWebToken() {
    setMessage('')
    setTransactionHash('')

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

      // 사이트에 연결된 네트워크가 Base Sepolia인지 확인해.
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

      // 테스트로 WEB 0.5개를 판매해.
      const tokenAmount = parseUnits('0.5', 18)

      const tokenBalance = await publicClient.readContract({
        address: tokenAddress,
        abi: erc20Abi,
        functionName: 'balanceOf',
        args: [account],
      })

      if (tokenBalance < tokenAmount) {
        setMessage('WEB 토큰이 0.5개 이상 필요해요.')
        return
      }

      // Router가 내 WEB을 사용할 수 있는 잔여 한도를 확인해.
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

      // 승인 대기 중 계정이나 네트워크가 바뀌었는지 확인해.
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

      // WEB을 WETH로 교환한 뒤 Router가 ETH로 바꿔서 보내줘.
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

      // 현재 예상 수량의 99% 미만을 받게 되면 거래를 실패시켜.
      const minEthAmount = (expectedEthAmount * 99n) / 100n

      if (minEthAmount <= 0n) {
        setMessage('최소 수령량이 너무 작아요.')
        return
      }

      const deadline = BigInt(Math.floor(Date.now() / 1000) + 20 * 60)

      // 거래가 가능한지 먼저 시뮬레이션해.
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
    <section className="page">
      <span className="badge">TRADE</span>
      <h1>거래</h1>

      <p className="description">
        WEB과 테스트 ETH를 유동성 풀에 추가해요.
      </p>

      <div className="card form-card">
        <h2>유동성 추가 테스트</h2>

        <p>토큰: WEB</p>
        <p>추가할 WEB: 10 WEB</p>
        <p>추가할 ETH: 0.00001 ETH</p>
        <p>네트워크: Base Sepolia</p>

        <button
          className="primary-button"
          type="button"
          onClick={addLiquidity}
          disabled={isLoading}
        >
          {isLoading ? '처리 중...' : '유동성 추가하기'}
        </button>

        <p>구매 테스트: 0.000001 ETH → WEB</p>

        <button
          className="primary-button"
          type="button"
          onClick={buyWebToken}
          disabled={isLoading}
        >
          {isLoading ? '처리 중...' : 'WEB 구매하기'}
        </button>

        <p>판매 테스트: 0.5 WEB → ETH</p>

        <button
          className="primary-button"
          type="button"
          onClick={sellWebToken}
          disabled={isLoading}
        >
          {isLoading ? '처리 중...' : 'WEB 판매하기'}
        </button>

        {/* 진행 상황이나 오류 메시지가 있을 때만 표시 */}
        {message && <p>{message}</p>}

        {/* 트랜잭션 해시가 생기면 BaseScan 링크를 표시 */}
        {transactionHash && (
          <p>
            <a
              href={`https://sepolia.basescan.org/tx/${transactionHash}`}
              target="_blank"
              rel="noreferrer"
            >
              BaseScan에서 트랜잭션 확인
            </a>
          </p>
        )}
      </div>
    </section>
  )
}

export default TradePage