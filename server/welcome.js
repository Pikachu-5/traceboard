import {PutItemCommand} from '@aws-sdk/client-dynamodb'
import {grantRequest,hosted} from './cloud.js'

// A per-account presentation preference, not an analytics event. A conditional
// write grants the single automatic display even across devices or racing tabs.
export const welcomeGuide=process.env.TRACEBOARD_GUIDE!=='0'
export function createWelcomeClaim({
  send=grantRequest,table=process.env.TABLE,expiresAt=process.env.EXPIRES,now=Date.now
}={}) {
  return async (user,signal)=>{
    const until=Date.parse(expiresAt)
    if(!table||typeof user!=='string'||!(/^[a-zA-Z0-9_-]{1,128}$/).test(user)||
      user==='local'||!Number.isFinite(until)||until<=now()||signal?.aborted)return false
    try{
      await send(new PutItemCommand({
        TableName:table,
        Item:{pk:{S:'guide#'+user},sk:{S:'welcome'},expires:{N:String(Math.floor(until/1000))}},
        ConditionExpression:'attribute_not_exists(pk)'
      }),AbortSignal.any([AbortSignal.timeout(3500),...(signal?[signal]:[])]))
      return !signal?.aborted
    }catch{
      // Already claimed, unavailable or ambiguous write: never re-nag.
      // Help remains available without consulting or writing this row.
      return false
    }
  }
}
const claim=createWelcomeClaim()
export const claimWelcome=(user,signal)=>hosted&&welcomeGuide?claim(user,signal):false
