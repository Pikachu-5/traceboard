// Used by all paid actions so a judge can continue with the source index after
// either allowance is used. Access and accounting stay entirely on the server.
export function judgeLimitMessage(code){
  if(code==='JUDGE_SESSION_LIMIT')return 'Judge limit reached. Your session’s AI allowance is used.'
  if(code==='JUDGE_BUDGET')return 'Today’s judge limit reached. Shared AI access resets at midnight IST.'
  return ''
}

export function untilNextISTDay(now=Date.now()){
  const offset=(5*60+30)*60_000,day=24*60*60_000
  return day-(now+offset)%day
}
