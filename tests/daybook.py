import httpx,secrets,uuid
from playwright.sync_api import sync_playwright
root='http://127.0.0.1:3427'
agent=httpx.Client(base_url=root,trust_env=False)
pw=secrets.token_hex(16)
assert agent.post('/api/setup',json=dict(name='Owner',username='owner',password=pw,confirm=pw,timezone='America/Los_Angeles')).is_success
assert agent.post('/api/users',json=dict(username='member',name='Other',password=pw)).is_success
other=httpx.Client(base_url=root,trust_env=False)
assert other.post('/api/auth/login',json=dict(username='member',password=pw)).is_success
assert other.post('/api/daybook',json=dict(enable=True),headers={'origin':root}).status_code==403
url='/api/integrations/assistant'
assert agent.get(url+'/changes').status_code==404
key=agent.post('/api/daybook',json=dict(enable=True),headers={'origin':root}).json()['key']
service=httpx.Client(base_url=root+url,trust_env=False,headers={'Authorization':'Bearer '+key})
assert agent.get(url+'/changes').status_code==401
epoch=service.get('/changes').json()['epoch']
ref=str(uuid.uuid4())
def submit():
 return service.put('/tasks/'+ref,headers={'If-Match':'"'+epoch+'"'},json={'title':'Example card','description':'Paper test','dueDate':'2027-03-03'})
reply=submit()
assert reply.status_code==201,reply.status_code
assert submit().status_code==200
ident=reply.json()['todoId']
assert agent.patch(f'/api/todos/{ident}',json={'status':'done'}).status_code==409
print('HTTP pairing, access control and idempotency passed',flush=True)
with sync_playwright() as p:
 browser=p.chromium.launch(executable_path="/usr/bin/google-chrome")
 for api in (agent,other):
  c=browser.new_context(viewport={'width':390,'height':840})
  c.add_cookies([{'name':k,'value':v,'url':root} for k,v in api.cookies.items()])
  tab=c.new_page()
  tab.set_default_timeout(5000)
  tab.goto(root+'/todos')
  if api==other:
   assert 'Example card' not in tab.locator('body').inner_text()
   assert 'Printer' not in tab.locator('body').inner_text()
   continue
  tab.locator('button:visible').filter(has_text='Example card').first.click()
  tab.get_by_text('Decline paper').wait_for()
  tab.goto(root+f'/todos/{ident}')
  tab.get_by_role('button',name='Approve',exact=True).click()
  tab.get_by_role('button',name='Done',exact=True).wait_for()
  tab.get_by_role('button',name='Done',exact=True).click()
  tab.get_by_role('button',name='Done',exact=True).and_(tab.locator('button[aria-pressed=true]')).wait_for()
  tab.goto(root+'/users')
  tab.locator('input[name=name][value=Other]').wait_for()
  tab.goto(root+'/printer')
  tab.get_by_text('Replace pairing key').wait_for()
 browser.close()
assert [e['event'] for e in service.get('/changes').json()['events']]==['submitted','approved','completed']
print('Mobile board, member isolation, owner users, QR editor, approval and completion passed')
