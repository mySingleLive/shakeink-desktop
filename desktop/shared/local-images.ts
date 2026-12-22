export const MAX_WORK_IMAGE_PIXELS = 40_000_000
export const MAX_CHAT_IMAGE_BYTES = 32 * 1024 * 1024

const uuid="[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}"
const workImage=new RegExp(`^/_desktop/assets/(${uuid})/(${uuid}\\.(?:png|jpg|webp|gif))$`)
const sceneImage=new RegExp(`^/api/novels/([A-Za-z0-9_-]{1,200})/scenes/([A-Za-z0-9_-]{1,200})/images/(${uuid})/asset$`)
const chatImage = new RegExp(`^/_desktop/chat-images/(${uuid}\\.(?:png|jpg|webp|gif))$`)
export function localImageRequest(input:string):{kind:"work";workspaceId:string;filename:string}|{kind:"scene";path:string}|{kind:"chat";filename:string}|null{
 if(input.length>1000||/[?#%\\]/.test(input))return null
 const work=workImage.exec(input);if(work)return{kind:"work",workspaceId:work[1],filename:work[2]}
 const chat=chatImage.exec(input);if(chat)return{kind:"chat",filename:chat[1]}
 return sceneImage.test(input)?{kind:"scene",path:input}:null
}
