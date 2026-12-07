// docs/617 E2E: isolated root iiq-617 (copied model state, no works), main-repo build, restored LotmVerification runtime.
import {_electron as electron} from '/Users/dt_flys/Projects/shakeink-desktop/node_modules/playwright/index.mjs'
import {homedir} from 'node:os'
export const ROOT=`${homedir()}/shakeink-test-roots/iiq-617`
export const WORKS=`${homedir()}/shakeink-test-roots/iiq-617-works`
export const SOURCES=`${homedir()}/shakeink-test-roots/iiq-617-sources`
export const EVIDENCE=`${homedir()}/shakeink-test-roots/iiq-617-evidence`
export const APP='/Users/dt_flys/Projects/shakeink-desktop'
export const RUNTIME=`${homedir()}/shakeink-test-roots/runtime/LotmVerification.app/Contents/MacOS/Electron`
export async function launch(extraEnv={}){
 const app=await electron.launch({executablePath:RUNTIME,args:[APP],cwd:APP,env:{...process.env,SHAKEINK_TEST_ROOT:ROOT,...extraEnv},timeout:90000})
app.process().stderr.on('data',b=>process.env.IIQ_STDERR&&import('node:fs').then(fs=>fs.appendFileSync(process.env.IIQ_STDERR,b)))
 const page=await app.firstWindow({timeout:90000});page.setDefaultTimeout(60000)
 await page.getByRole('button',{name:'导入作品',exact:true}).waitFor({timeout:90000})
 const boot=await page.evaluate(()=>window.desktop.bootstrap());if(boot.dataRoot!==ROOT)throw Error('not the isolated root: '+boot.dataRoot)
 return {app,page,boot}
}
