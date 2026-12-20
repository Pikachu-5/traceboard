// React Bits BlurText, adapted to a single word entrance using CSS keyframes.
import React from 'react'

export default function BlurText({text,delay=42}){
  return <span className="blur-text" key={text}>
    <span className="sr-only">{text}</span>
    {text.split(' ').map((word,i)=><React.Fragment key={i}>
      {i?' ':''}<span aria-hidden="true" style={{animationDelay:i*delay+'ms'}}>{word}</span>
    </React.Fragment>)}
  </span>
}
