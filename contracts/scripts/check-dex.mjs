import { createPublicClient, http, parseAbi } from 'viem'
import { baseSepolia } from 'viem/chains'

// Base Sepolia의 Uniswap V2 Router 주소
const routerAddress = '0x1689E7B1F10000AE47eBfE339a4f69dECd19F602'

// Base Sepolia의 WETH 주소
const expectedWethAddress = '0x4200000000000000000000000000000000000006'

const routerAbi = parseAbi([
  'function factory() view returns (address)',
  'function WETH() view returns (address)',
])

const client = createPublicClient({
  chain: baseSepolia,
  transport: http('https://sepolia.base.org'),
})

async function main() {
  const chainId = await client.getChainId()
  console.log('네트워크 ID:', chainId)

  if (chainId !== baseSepolia.id) {
    throw new Error('Base Sepolia 네트워크가 아닙니다.')
  }

  const routerCode = await client.getBytecode({
    address: routerAddress,
  })

  if (!routerCode || routerCode === '0x') {
    throw new Error('Router 주소에서 컨트랙트를 찾지 못했습니다.')
  }

  const factoryAddress = await client.readContract({
    address: routerAddress,
    abi: routerAbi,
    functionName: 'factory',
  })

  const wethAddress = await client.readContract({
    address: routerAddress,
    abi: routerAbi,
    functionName: 'WETH',
  })

  const factoryCode = await client.getBytecode({
    address: factoryAddress,
  })

  const wethCode = await client.getBytecode({
    address: wethAddress,
  })

  console.log('Router 주소:', routerAddress)
  console.log('Factory 주소:', factoryAddress)
  console.log('WETH 주소:', wethAddress)
  console.log(
    'Factory 컨트랙트 존재:',
    Boolean(factoryCode && factoryCode !== '0x'),
  )
  console.log(
    'WETH 컨트랙트 존재:',
    Boolean(wethCode && wethCode !== '0x'),
  )
  console.log(
    'WETH 주소 일치:',
    wethAddress.toLowerCase() === expectedWethAddress.toLowerCase(),
  )

    // 우리가 웹에서 만든 WEB 토큰
  const webTokenAddress = '0x2a751ca36e37cf97599d6f7e986cca27638098e7'

  const factoryAbi = parseAbi([
    'function getPair(address tokenA, address tokenB) view returns (address)',
  ])

  const pairAddress = await client.readContract({
    address: factoryAddress,
    abi: factoryAbi,
    functionName: 'getPair',
    args: [webTokenAddress, wethAddress],
  })

  console.log('WEB/WETH 풀 주소:', pairAddress)

  if (pairAddress === '0x0000000000000000000000000000000000000000') {
    console.log('아직 WEB/WETH 풀이 없습니다.')
  } else {
    console.log('WEB/WETH 풀이 이미 존재합니다.')
  }
}

main().catch((error) => {
  console.error('확인 중 오류가 발생했어요:', error)
})