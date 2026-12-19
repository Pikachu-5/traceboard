import {PollyClient,SynthesizeSpeechCommand} from '@aws-sdk/client-polly'
import {createHash} from 'node:crypto'
import {lessonCues} from '../src/lesson.js'
import {ApiError,requireValue} from './errors.js'

export const voices=Object.freeze({
  Olivia:'Australian',Matthew:'American',Tiffany:'American',Amy:'British',
  Brian:'British',Kiara:'Indian',Arjun:'Indian',Niamh:'Irish'
})
const hash=(user,snapshot,text)=>createHash('sha256').update(JSON.stringify([user,snapshot,text])).digest('hex')

// Only previously validated captions can be narrated. Store fingerprints,
// never source text, audio or arbitrary user-provided scripts.
export function createNarrator(client=new PollyClient({region:'ap-southeast-2',maxAttempts:1})){
  const approved=new Map()
  let remaining=20_000
  function remember(user,snapshot,result){
    const lines=result.plan?.actions?.length?lessonCues(result.plan.actions,result.steps):[result.text]
    for(const text of lines){
      if(!text)continue
      approved.set(hash(user,snapshot,text),Date.now()+30*60_000)
      if(approved.size>512)approved.delete(approved.keys().next().value)
    }
  }
  async function speak(user,{snapshotId,text,voice,consent},signal){
    requireValue(consent===true&&typeof voice==='string'&&Object.hasOwn(voices,voice),'Select a narration voice.',403)
    requireValue(typeof text==='string'&&text.length>0&&text.length<=3000,'Choose a shorter lesson.')
    requireValue(approved.get(hash(user,snapshotId,text))>Date.now(),'Ask again to refresh this lesson.',403)
    if(text.length>remaining)throw new ApiError('Speech allowance used. Choose Device voice.',429,'SPEECH_LIMIT')
    signal.throwIfAborted()
    remaining-=text.length
    try{
      const result=await client.send(new SynthesizeSpeechCommand({
        Engine:'generative',TextType:'text',VoiceId:voice,Text:text,OutputFormat:'mp3'
      }),{abortSignal:AbortSignal.any([signal,AbortSignal.timeout(15000)])})
      const audio=await result.AudioStream.transformToByteArray()
      return {audio:Buffer.from(audio).toString('base64')}
    }catch{
      throw new ApiError('Polly unavailable. Choose Device voice or read the captions.',502,'SPEECH_UNAVAILABLE')
    }
  }
  return {remember,speak}
}
