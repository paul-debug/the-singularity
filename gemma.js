import {globSync} from 'node:fs'
import {homedir} from 'node:os'
import {join} from 'node:path'
import {spawn} from 'node:child_process'

const hub=process.env.HF_HUB_CACHE || join(homedir(),'.cache','huggingface','hub')
const [file]=globSync('models--ggml-org--gemma-4-12B-it-GGUF/snapshots/*/gemma-4-12B-it-Q4_0.gguf',{cwd:hub})
const model=process.env.GEMMA_PATH || (file && join(hub,file))
if(!model)throw new Error('Set GEMMA_PATH to the local Gemma GGUF file.')
const server=spawn('llama',['serve','--offline','--host','127.0.0.1','--port',process.env.LLAMA_PORT||'9931',
  '-m',model,'--alias','gemma-4-12b','--ctx-size','8192','--parallel','1',
  '--no-mmproj','--no-webui','--reasoning-budget','0','--cors-origins','http://127.0.0.1:4180'],{stdio:'inherit',windowsHide:true})
server.on('exit',code=>{process.exitCode=code??1})
