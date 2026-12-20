// Read-only input, deterministic output. Never re-synthesize the entire running stack
// just to add the portal: its deployed template may contain release-only settings.
import {readFileSync,writeFileSync} from 'node:fs'
import {resolve} from 'node:path'
import {pathToFileURL} from 'node:url'

export const portalId='JudgePortalDistribution'
export const portalEnv='TRACEBOARD_JUDGE_PORTAL_ORIGIN'
export const originValue={'Fn::Join':['',['https://',{'Fn::GetAtt':[portalId,'DomainName']}]]}
export function withJudgePortal(source) {
  const t=structuredClone(source)
  if(t.Resources[portalId]||t.Outputs?.JudgePortalOrigin)throw Error('Portal already present; do not create a duplicate.')
  const matches=typ=>Object.entries(t.Resources).filter(([,r])=>r.Type===typ)
  const distributions=matches('AWS::CloudFront::Distribution'),tasks=matches('AWS::ECS::TaskDefinition')
  if(distributions.length!==1)throw Error('Expected exactly one app distribution.')
  const [id,primary]=distributions[0]; const current=primary.Properties.DistributionConfig
  const origin=current.Origins?.[0]
  if(current.Origins?.length!==1||!origin?.VpcOriginConfig?.VpcOriginId||!origin?.DomainName||current.DefaultCacheBehavior.TargetOriginId!==origin.Id)throw Error('App VPC origin not recognized.')
  const containers=tasks.flatMap(([,r])=>r.Properties.ContainerDefinitions).filter(c=>c.Environment?.some(e=>e.Name==='TRACEBOARD_PUBLIC_HOST'&&JSON.stringify(e.Value)===JSON.stringify({'Fn::GetAtt':[id,'DomainName']})))
  if(containers.length!==1||containers[0].Environment.some(e=>e.Name===portalEnv))throw Error('Expected one app container without an existing portal configuration.')
  t.Resources[portalId]={
    Type:'AWS::CloudFront::Distribution',Metadata:{'com.aws.cloudformation.Context':{
      why:'Publish only the judge portal static assets on a separate host.',must:'Reuse the existing private origin and stack expiry; read-only viewer methods.'
    }},Properties:{
      DistributionConfig:{Comment:'Traceboard judge portal: static GET/HEAD only',Enabled:true,IPV6Enabled:true,HttpVersion:'http2',PriceClass:'PriceClass_100',
        Origins:[structuredClone(origin)],DefaultCacheBehavior:{TargetOriginId:origin.Id,ViewerProtocolPolicy:'https-only',Compress:true,
          AllowedMethods:['GET','HEAD'],CachedMethods:['GET','HEAD'],CachePolicyId:'4135ea2d-6df8-44a3-9df3-4b5a84be39ad',OriginRequestPolicyId:'216adef6-5c7f-47e4-b989-5492eafa07d3'}},
      Tags:structuredClone(primary.Properties.Tags||[{Key:'Project',Value:'TraceboardDemo'}])
    }
  }
  containers[0].Environment.push({Name:portalEnv,Value:structuredClone(originValue)})
  ;((t.Metadata??={}).AWSToolsMetrics??={}).AWSAgentToolkit='aws-cloudformation@3'
  ;(t.Outputs??={}).JudgePortalOrigin={Value:structuredClone(originValue)}
  return t
}
if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href){
  const [input,output]=process.argv.slice(2)
  if(!input||!output||resolve(input)===resolve(output))throw Error('Usage: node template.mjs original.json separate-output.json')
  writeFileSync(output, JSON.stringify(withJudgePortal(JSON.parse(readFileSync(input,'utf8').replace(/^\uFEFF/,''))))+'\n')
}
