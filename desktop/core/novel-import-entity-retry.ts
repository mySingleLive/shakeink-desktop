export const ITEM_CONTENT_FILTERED='模型服务因内容过滤未返回这件物品的资料，已保留其他结果。'
// The same transport failures are retryable for a whole entity and for a
// name-only subrequest. Retrying a name must never regenerate the entity.
export function importHttpStatus(message:string){return /HTTP[ (（]+(\d{3})/iu.exec(message)?.[1]}
export function retryableEntityFailure(message:string,correctable=false){
 const status=importHttpStatus(message)
 if(/预算|容量|授权|取消|暂停|配置|密钥|余额|配额|保存|已变化|来源文件|权限/u.test(message))return false
 return status?/^(408|425|429|500|502|503|504|52[0-4])$/u.test(status):
  correctable||/^模型(?:返回结构不完整|未返回可解析的 JSON|输出未完整结束|返回的世界观归属与清单不一致|返回的上级不在已选清单中)/u.test(message)||/(?:网络|请求超时|连接超时|模型结构化输出请求失败|服务暂不可用|ECONNRESET|ETIMEDOUT|EAI_AGAIN|fetch failed|timed? ?out|rate.limit|^Server (Error|Overloaded)$)/iu.test(message)
}
