// Atualizar o Tome (ADR 0041): procura uma Release do Runas-Tome mais nova que a do app/package.json e troca o
// endereço e o hash do pacote. Quem chama é o workflow tome-atualizar.yml; também roda à mão, com o gh logado:
//
//   node .github/tome-atualizar.mjs procurar estado.json
//     Só lê. Imprime `versao=X.Y.Z` (vazio se não há o que fazer) e `fechar=[…]` (PRs do robô a fechar, com o
//     comentário), no formato do $GITHUB_OUTPUT, e guarda em estado.json o que o passo seguinte usa.
//   node .github/tome-atualizar.mjs trocar estado.json corpo.md
//     Baixa o .tgz, confere o SHA-256 da Release, troca o endereço no app/package.json e no lock (sem instalar nada
//     nem rodar scripts) e escreve o corpo do PR.
import { execFileSync } from "node:child_process"
import { createHash } from "node:crypto"
import { readFileSync, writeFileSync } from "node:fs"

const TOME = "Player07x/Runas-Tome"
// Os PRs do robô são os de branch tome-auto/<versão>; os outros PRs que mexem no Tome são feitos à mão.
const PREFIXO = "tome-auto/"
const REPO = process.env.GITHUB_REPOSITORY ?? "Player07x/Runas-Codex"
const raiz = new URL("..", import.meta.url)

const gh = (...args) => execFileSync("gh", args, { encoding: "utf8", maxBuffer: 64 * 1024 * 1024 })
const ghJson = (...args) => JSON.parse(gh(...args))
const lerJson = (caminho) => JSON.parse(readFileSync(new URL(caminho, raiz), "utf8"))
const aviso = (texto) => {
  console.error(texto)
  if (process.env.GITHUB_STEP_SUMMARY) writeFileSync(process.env.GITHUB_STEP_SUMMARY, `${texto}\n\n`, { flag: "a" })
}

const enderecoDe = (versao) => `https://github.com/${TOME}/releases/download/v${versao}/runas-tome-${versao}.tgz`
function versaoDoEndereco(endereco) {
  const achada = /\/releases\/download\/v(\d+\.\d+\.\d+)\/runas-tome-\1\.tgz$/.exec(endereco ?? "")
  return achada ? achada[1] : null
}
function comparar(a, b) {
  const [x, y] = [a, b].map((versao) => versao.split(".").map(Number))
  for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return x[i] - y[i]
  return 0
}

function versaoAtual() {
  const endereco = lerJson("app/package.json").dependencies["@runas/tome"]
  const versao = versaoDoEndereco(endereco)
  if (!versao) throw new Error(`O @runas/tome do app/package.json não é o endereço de uma Release: ${endereco}`)
  return versao
}

// Releases publicadas com o pacote e o SHA-256 ao lado, da mais velha para a mais nova. Todas as do Tome 0.x são
// pré-release: o /releases/latest do GitHub não as vê, por isso a lista inteira. Versão com sufixo (-rc…) fica de fora.
function releases() {
  return ghJson("api", `repos/${TOME}/releases?per_page=100`)
    .filter((release) => !release.draft && /^v\d+\.\d+\.\d+$/.test(release.tag_name))
    .map((release) => ({ versao: release.tag_name.slice(1), url: release.html_url, notas: release.body ?? "", anexos: release.assets.map((anexo) => anexo.name) }))
    .filter(({ versao, anexos }) => anexos.includes(`runas-tome-${versao}.tgz`) && anexos.includes(`runas-tome-${versao}.tgz.sha256`))
    .map(({ anexos, ...release }) => release)
    .sort((a, b) => comparar(a.versao, b.versao))
}

// A versão do Tome que o branch de um PR usa (null se o app/package.json dele não aponta para uma Release).
function versaoNoPr(sha) {
  try {
    const arquivo = ghJson("api", `repos/${REPO}/contents/app/package.json?ref=${sha}`)
    return versaoDoEndereco(JSON.parse(Buffer.from(arquivo.content, "base64").toString("utf8")).dependencies?.["@runas/tome"])
  } catch {
    return null
  }
}

function procurar(caminhoEstado) {
  const atual = versaoAtual()
  const lista = releases()
  // REST e não `gh pr list`: com a lista de commits, a consulta GraphQL passa do limite do GitHub.
  const abertos = ghJson("api", `repos/${REPO}/pulls?state=open&per_page=100`)
    .filter((pr) => pr.head.repo?.full_name === REPO)
    .map((pr) => ({ numero: pr.number, branch: pr.head.ref, sha: pr.head.sha }))
  const robos = abertos
    .filter((pr) => pr.branch.startsWith(PREFIXO))
    .map((pr) => ({ numero: pr.numero, versao: pr.branch.slice(PREFIXO.length) }))
    .filter((pr) => /^\d+\.\d+\.\d+$/.test(pr.versao))
    .map((pr) => ({ ...pr, adaptado: ghJson("api", `repos/${REPO}/pulls/${pr.numero}`).commits > 1 }))
  // PRs feitos à mão que levam o Codex a um Tome mais novo que o da main (como o #282 levou à 0.12.0).
  const deles = abertos
    .filter((pr) => !pr.branch.startsWith(PREFIXO))
    .map((pr) => ({ numero: pr.numero, versao: versaoNoPr(pr.sha) }))
    .filter((pr) => pr.versao && comparar(pr.versao, atual) > 0)
    .sort((a, b) => comparar(a.versao, b.versao))
  const coberta = deles.at(-1)

  // PR do robô que perdeu o sentido sai, a não ser que alguém já tenha adaptado código nele: esse fica para quem fez.
  const fechar = []
  const fechavel = (pr, comentario) => {
    if (pr.adaptado) aviso(`O #${pr.numero} (Tome ${pr.versao}) tem commits além do robô; fica aberto. ${comentario}`)
    else fechar.push({ numero: pr.numero, comentario })
  }
  for (const pr of robos) {
    if (comparar(pr.versao, atual) <= 0) fechavel(pr, `A main já está no Tome ${atual}.`)
    else if (coberta && comparar(pr.versao, coberta.versao) <= 0) fechavel(pr, `O #${coberta.numero} já leva o Codex ao Tome ${coberta.versao}.`)
  }

  const maisNova = lista.at(-1)
  let alvo = maisNova && comparar(maisNova.versao, atual) > 0 ? maisNova.versao : null
  if (!alvo) aviso(`A main já está no Tome ${atual}, a Release mais nova.`)
  else if (coberta && comparar(coberta.versao, alvo) >= 0) {
    aviso(`O #${coberta.numero} já leva o Codex ao Tome ${coberta.versao}; nada a abrir.`)
    alvo = null
  } else if (robos.some((pr) => pr.versao === alvo)) {
    aviso(`O PR do Tome ${alvo} já está aberto.`)
    alvo = null
  } else {
    // Se alguém fechou o PR desta versão sem mesclar, o robô não insiste: a próxima Release abre outro.
    const dono = REPO.split("/")[0]
    const anteriores = ghJson("api", `repos/${REPO}/pulls?state=all&head=${dono}:${PREFIXO}${alvo}`)
    if (anteriores.length > 0) {
      aviso(`O #${anteriores[0].number} (Tome ${alvo}) já existiu e está ${anteriores[0].merged_at ? "mesclado" : "fechado"}; o robô não reabre.`)
      alvo = null
    }
  }
  if (alvo) {
    for (const pr of robos) {
      if (comparar(pr.versao, alvo) < 0 && !fechar.some((item) => item.numero === pr.numero)) fechavel(pr, `Substituído por {novo} (Tome ${alvo}).`)
    }
    aviso(`Tome ${alvo} saiu; a main está no ${atual}. Abrindo o PR ${PREFIXO}${alvo}.`)
  }

  const estado = {
    atual,
    alvo,
    releases: lista.filter((release) => comparar(release.versao, atual) > 0 && (!alvo || comparar(release.versao, alvo) <= 0)),
    deles,
    adaptados: robos.filter((pr) => pr.adaptado && alvo && comparar(pr.versao, alvo) < 0),
  }
  writeFileSync(caminhoEstado, JSON.stringify(estado, null, 1))
  console.log(`versao=${alvo ?? ""}`)
  console.log(`fechar=${JSON.stringify(fechar)}`)
}

// Os pacotes do lock que mudaram fora do próprio Tome e da linha dele no app (o que a regra 8 manda conferir).
function pacotesMudados(antes, depois) {
  const ignorar = new Set(["", "app", "desktop", "mobile", "node_modules/@runas/tome"])
  const chaves = new Set([...Object.keys(antes.packages), ...Object.keys(depois.packages)])
  return [...chaves]
    .filter((chave) => !ignorar.has(chave) && JSON.stringify(antes.packages[chave]) !== JSON.stringify(depois.packages[chave]))
    .map((chave) => ({ chave, nome: chave.split("node_modules/").at(-1), antes: antes.packages[chave]?.version ?? null, depois: depois.packages[chave] ?? null }))
}

async function idadeEmDias(nome, versao) {
  const resposta = await fetch(`https://registry.npmjs.org/${nome.replace("/", "%2F")}`)
  if (!resposta.ok) return null
  const publicada = (await resposta.json()).time?.[versao]
  return publicada ? Math.floor((Date.now() - Date.parse(publicada)) / 86_400_000) : null
}

async function baixar(endereco) {
  const resposta = await fetch(endereco)
  if (!resposta.ok) throw new Error(`${endereco}: ${resposta.status} ${resposta.statusText}`)
  return Buffer.from(await resposta.arrayBuffer())
}

async function trocar(caminhoEstado, caminhoCorpo) {
  const estado = JSON.parse(readFileSync(caminhoEstado, "utf8"))
  const { alvo } = estado
  if (!alvo) throw new Error("O estado não tem versão nova para trocar.")
  const endereco = enderecoDe(alvo)

  // O arquivo tem de ser o que o workflow Release do Tome publicou: o SHA-256 ao lado diz qual é.
  const pacote = await baixar(endereco)
  const sha256 = createHash("sha256").update(pacote).digest("hex")
  const publicado = (await baixar(`${endereco}.sha256`)).toString("utf8").trim().split(/\s+/)[0]
  if (sha256 !== publicado) throw new Error(`O .tgz baixado (${sha256}) não bate com o SHA-256 da Release (${publicado}).`)
  const integridade = `sha512-${createHash("sha512").update(pacote).digest("base64")}`

  const antes = lerJson("package-lock.json")
  // Só o lock: nada é instalado e nenhum script roda (--package-lock-only, --ignore-scripts).
  execFileSync("npm", ["install", "--package-lock-only", "--ignore-scripts", "--no-audit", "--no-fund", "-w", "app", endereco], {
    cwd: raiz,
    stdio: ["ignore", "inherit", "inherit"],
  })
  const depois = lerJson("package-lock.json")
  const tome = depois.packages["node_modules/@runas/tome"]
  if (lerJson("app/package.json").dependencies["@runas/tome"] !== endereco) throw new Error("O app/package.json não ficou com o endereço novo.")
  if (tome?.version !== alvo || tome.resolved !== endereco || tome.integrity !== integridade) {
    throw new Error(`O lock não ficou com o Tome ${alvo} conferido: ${JSON.stringify(tome)}`)
  }

  // Regra 8: as dependências que o Tome trouxer seguem a regra inteira (duas semanas, sem script de instalação).
  const linhas = []
  for (const pacoteMudado of pacotesMudados(antes, depois)) {
    if (!pacoteMudado.depois) {
      linhas.push(`- \`${pacoteMudado.nome}\` ${pacoteMudado.antes}: saiu do lock.`)
      continue
    }
    const versao = pacoteMudado.depois.version
    const problemas = []
    if (pacoteMudado.depois.hasInstallScript) problemas.push("**tem script de instalação**")
    if (pacoteMudado.depois.resolved?.startsWith("https://registry.npmjs.org/")) {
      const dias = await idadeEmDias(pacoteMudado.nome, versao)
      if (dias === null) problemas.push("não consegui ver a data de publicação")
      else if (dias < 14) problemas.push(`**publicada há ${dias} dias** (a regra pede mais de 14)`)
      else problemas.push(`publicada há ${dias} dias`)
    } else problemas.push(`vem de \`${pacoteMudado.depois.resolved}\``)
    linhas.push(`- \`${pacoteMudado.nome}\` ${pacoteMudado.antes ?? "(novo)"} → ${versao}: ${problemas.join("; ")}.`)
  }

  const execucao = process.env.GITHUB_RUN_ID ? `${process.env.GITHUB_SERVER_URL}/${REPO}/actions/runs/${process.env.GITHUB_RUN_ID}` : null
  const ultima = estado.releases.at(-1)
  // Cada seção é um bloco; os itens de uma lista ficam juntos, senão o GitHub os separa como parágrafos.
  const secao = (titulo, ...itens) => [`## ${titulo}`, itens.join("\n")].join("\n\n")
  const outros = [
    ...estado.deles.map((pr) => `- #${pr.numero} leva ao Tome ${pr.versao}: o que for mesclado depois vai ter conflito no endereço.`),
    ...estado.adaptados.map((pr) => `- #${pr.numero} (Tome ${pr.versao}, do robô) tem adaptações feitas à mão: traga-as para cá e feche-o.`),
  ]
  // As notas começam em "# Runas-Tome X": os títulos descem dois níveis para ficar abaixo das seções deste PR.
  const notas = (texto) => texto.trim().replace(/^(#{1,4}) /gm, "$1## ")
  const corpo = [
    `Saiu o **Runas-Tome ${alvo}** ([Release](${ultima?.url ?? `https://github.com/${TOME}/releases/tag/v${alvo}`})); a main está no ${estado.atual}. ` +
      `Este PR foi aberto pelo workflow **Atualizar o Tome**${execucao ? ` ([execução](${execucao}))` : ""} e só troca o endereço do ` +
      "pacote no `app/package.json` e o hash no `package-lock.json` (ADR 0041).",
    secao(
      "O que o robô conferiu",
      `- O \`.tgz\` baixado bate com o SHA-256 publicado na Release (\`${sha256}\`), e o hash do lock é o desse arquivo.`,
      linhas.length === 0
        ? "- Nenhum outro pacote do lock mudou: as dependências do Tome continuam as mesmas."
        : `- Pacotes do lock que mudaram junto (regra 8 do AGENTS.md: confira os marcados antes de mesclar):\n${linhas.map((linha) => `  ${linha}`).join("\n")}`,
    ),
    secao(
      "Antes de mesclar",
      "- [ ] Todos os checks verdes, não só o `check` exigido pela proteção da main (o auto-merge mescla só com ele). O Tome " +
        "roda na tela do celular, então o `android-vault` também conta.",
      "- [ ] Se a API do Tome mudou, o typecheck ou os testes ficam vermelhos aqui: adapte o código **neste branch**, com " +
        "commits normais, e conte neste PR o que mudou e o que ficou sem verificar.",
      "- [ ] Se a versão muda algo que o dono vê, acrescente no fim de `docs/04-testes-pendentes.md` o que conferir.",
    ),
    secao("O que ficou sem verificar", "O robô não abre o app nem roda testes: o que vale é o CI deste PR."),
    ...(outros.length > 0 ? [secao("Outros PRs com o Tome", ...outros)] : []),
  ]
  // O GitHub recusa corpo de PR com mais de 65.536 caracteres: com muitas versões puladas, as notas mais velhas viram
  // só o link da Release, da mais velha para a mais nova, até caber.
  const detalhes = estado.releases.map((release) => `<details${release.versao === alvo ? " open" : ""}><summary>Runas-Tome ${release.versao}</summary>\n\n${notas(release.notas)}\n\n</details>`)
  const montar = () => `${[...corpo, secao("Notas da Release", ...detalhes)].join("\n\n")}\n`
  for (let i = 0; i < estado.releases.length - 1 && montar().length > 60_000; i++) {
    detalhes[i] = `- [Runas-Tome ${estado.releases[i].versao}](${estado.releases[i].url})`
  }
  if (montar().length > 60_000) detalhes[detalhes.length - 1] = `- [Runas-Tome ${alvo}](${ultima.url}) (notas longas demais para o PR)`
  writeFileSync(caminhoCorpo, montar())
  console.error(`Tome ${estado.atual} → ${alvo} no app/package.json e no lock; corpo do PR em ${caminhoCorpo}.`)
}

const [comando, ...args] = process.argv.slice(2)
if (comando === "procurar" && args.length === 1) procurar(args[0])
else if (comando === "trocar" && args.length === 2) await trocar(args[0], args[1])
else {
  console.error("Uso: node .github/tome-atualizar.mjs procurar estado.json | trocar estado.json corpo.md")
  process.exit(2)
}
