import { createRequire } from "node:module"

/**
 * O Electron 44 baixa o binário na primeira vez que alguém carrega o pacote `electron`. No CI, vários arquivos de
 * teste o carregam ao mesmo tempo, cada um num worker, e os downloads disputam a mesma pasta (`File exists` em
 * `dist/locales`). Carregar uma vez aqui, antes dos workers, deixa o binário pronto para todos.
 */
export default function setup() {
  createRequire(import.meta.url)("electron")
}
