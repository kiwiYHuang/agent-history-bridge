import json, os, subprocess, tempfile, sqlite3
with tempfile.TemporaryDirectory() as home:
 os.environ['CODEX_HOME']=home
 def server():
  p=subprocess.Popen(['codex','app-server'],stdin=-1,stdout=-1,stderr=subprocess.DEVNULL,text=True)
  def rpc(method,**params):
   print(json.dumps(dict(id=1,method=method,params=params)),file=p.stdin,flush=True)
   for line in p.stdout:
    x=json.loads(line)
    if x.get('id')==1:
     if 'error' in x: raise Exception(x)
     return x['result']
  rpc('initialize',clientInfo=dict(name='test',version='1'),capabilities=dict(experimentalApi=True))
  rpc('thread/list')
  return p,rpc
 p,rpc=server()
 p.terminate();p.wait()
 code="""import {plan,write} from './bridge.mjs'
 const plans=await plan([{id:'a',root:process.cwd(),title:'測試',messages:['問','答','再問','再答'].map((text,i)=>({text,ts:1700000000000+i*1000,role:i%2?'assistant':'user'}))}])
 console.log(write(plans)[0])"""
 tid=subprocess.check_output(['node','--input-type=module','-e',code],text=True).strip()
 p,rpc=server()
 try:
  threads=rpc('thread/list')['data']
  assert threads[0]['id']==tid and threads[0]['projectId'] and threads[0]['name']=='測試'
  for method in ['thread/read','thread/turns/list','thread/resume']:
   r=rpc(method,threadId=tid,**({'includeTurns':True} if method=='thread/read' else {}))
   turns=r['thread']['turns'] if 'thread' in r else r['data'][::-1]
   assert [item.get('text') or item['content'][0]['text'] for turn in turns for item in turn['items']]==['問','答','再問','再答']
   print(method,'OK')
 finally:
  p.terminate();p.wait()
