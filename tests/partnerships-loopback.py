"""From the Leads root, after next build. Only loopback HTTP doubles and disposable fixtures."""
import hmac, uuid
import http.server, json, os, secrets, shutil, subprocess, tempfile, threading, time
from pathlib import Path
from urllib.parse import urlsplit, parse_qs
from urllib.request import build_opener, ProxyHandler, Request
from urllib.error import HTTPError
from playwright.sync_api import sync_playwright

def uid(n):
    return '00000000-0000-4000-8000-%012d' % n

def key():
    return secrets.token_hex(32)

base = 'http://127.0.0.1:3710'
mail = 'http://127.0.0.1:3711'
auth = 'http://127.0.0.1:3712'
opener = build_opener(ProxyHandler({}))
stamp = '2026-01-01T00:00:00.000Z'
individual = {n:key() for n in (1,2)}
with tempfile.TemporaryDirectory(prefix='p4-') as folder:
    root = Path(folder)
    db = root / 'leads.json'
    members = [dict(id=uid(100+n), auth_user_id=uid(110+n), role='member' if n != 3 else 'manager',
                    full_name='S'+str(n), email=f's{n}@example.invalid', active=True, title='Staff', created_at=stamp)
               for n in (1,2,3)]
    company = dict(id=uid(310), name='Synthetic client', domain='example.invalid', owner_id=uid(101),
                   service_fit=['data_collection'], fit_tier='high', priority='P1', date_found='2026-01-01',
                   created_at=stamp, updated_at=stamp, **{k:'' for k in 'industry region website company_size source source_url buying_signal proposed_pitch notes'.split()})
    deals = [dict(id=uid(300+n), company_id=uid(310), owner_id=uid(101), title='Fixture D'+str(n),
                  service_line='data_collection', stage='qualified', estimated_value=0,
                  next_action='Review', next_action_date='2027-01-01', created_at=stamp,
                  updated_at=stamp, stage_entered_at=stamp, notes='') for n in (1,2)]
    db.write_text(json.dumps(dict(team_members=members, opportunities=deals, companies=[company],
        contacts=[dict(id=uid(311), company_id=uid(310), full_name='Sample', email='sample@example.invalid',
          role='Contact',linkedin_url='',whatsapp='',phone='',is_primary=True,notes='',created_at=stamp)])))
    class Supabase(http.server.BaseHTTPRequestHandler):
        def log_message(self,*args):
            pass
        def reply(self, data, status=200):
            self.send_response(status)
            self.send_header('Content-Type','application/json')
            self.end_headers()
            self.wfile.write(json.dumps(data).encode())
        def do_POST(self):
            body=json.loads(self.rfile.read(int(self.headers['Content-Length'])))
            if self.path.startswith('/auth/v1/token'):
                for n, password in individual.items():
                    if body['email']==members[n-1]['email'] and body['password']==password:
                        return self.reply(dict(user=dict(id=uid(n+110),email=body['email']),
                            access_token=key(),refresh_token=key(),token_type='bearer',expires_in=3600))
            self.reply({},403)
        def do_GET(self):
            path=urlsplit(self.path)
            data=json.loads(db.read_text()).get(path.path.split('/')[-1],[])
            for k,values in parse_qs(path.query).items():
                if values[0].startswith(('eq.','ilike.')):
                    data=[r for r in data if str(r.get(k))==values[0].split('.',1)[1]]
            if 'object+json' in self.headers.get('Accept',''):
                return self.reply(data[0] if data else None)
            self.reply(data)
        def do_PATCH(self):
            self.rfile.read(int(self.headers['Content-Length']))
            self.do_GET()
    stub=http.server.ThreadingHTTPServer(('127.0.0.1',3712),Supabase)
    threading.Thread(target=stub.serve_forever,daemon=True).start()
    guard=root/'guard.cjs'
    guard.write_text("""
const original=global.fetch;
global.fetch=async (input,options)=>{
  let url=String(input.url || input);
  if(!['http://127.0.0.1:3712','http://127.0.0.1:3711'].includes(new URL(url).origin)) {
    require('fs').appendFileSync(process.env.BLOCKED,'x');
    throw Error('Nonlocal fetch denied');
  }
  return original(input,options);
};
""")
    common=dict(PATH=os.environ['PATH'],HOME=folder,NEXT_TELEMETRY_DISABLED='1',NODE_ENV='production',
        PARTNERSHIPS_READ='1',PARTNERSHIPS_READ_KEY=key(),ACES_LEGACY_INBOUND_SECRET=key(),
        BLOCKED=str(root/'blocked'),NODE_OPTIONS='--require='+str(guard))
    inbound=key()
    leadsenv=dict(common,SESSION_SECRET=key(),ACES_TEAM_PASSWORD=key(),PARTNERSHIPS_MAIL_ORIGIN=mail,
        NEXT_PUBLIC_SUPABASE_URL=auth,NEXT_PUBLIC_SUPABASE_ANON_KEY=key(),SUPABASE_SERVICE_ROLE_KEY=key(),
        INBOUND_MAIL_SECRET=inbound)
    pilot=root/'pilot'
    projects=root/'workzone'
    pilot.mkdir()
    projects.mkdir()
    (pilot/'approved.json').write_text(json.dumps(dict(approved=True,clientReference=uid(310),
        opportunityId=uid(301),deliverables='Speech annotations',acceptanceRules='Check every clip',
        unit='clips',volume=300,deadline='2027-01-10T16:00:00+08:00',timeZone='Asia/Manila',
        managerId=uid(103),staffingNeeds='Two reviewers')))
    (projects/'access.json').write_text(json.dumps(dict(reader=uid(101),managerEligible=True,
        allowedProjects=[uid(901),uid(902)])))
    (projects/(uid(901)+'.status.json')).write_text(json.dumps(dict(status='Active',nextMilestone='Review clips',
        approvedBlockers=[],refreshedAt=stamp,privateRate='hidden rate')))
    leadsenv.update(LEADS_PILOT_DIR=str(pilot),PARTNERSHIPS_SEND='1',P4_MAIL_KEY=key(),
        WORKZONE_HANDOFF='1',WORKZONE_SIMULATOR_DIR=str(projects))
    mailbox=root/'mail.json'
    mailbox.write_text(json.dumps(dict(count=0)))
    class Mail(Supabase):
        def do_POST(self):
            raw=self.rfile.read(int(self.headers['Content-Length']))
            b=json.loads(raw)
            if b['mailId']!=uid(201):
                return self.reply({},403)
            if self.path.endswith('/partnerships/read'):
                return self.reply(dict(v=1,threadId=uid(501),messages=[dict(id=uid(601),
                    subject='Fixture inquiry',text='Fixture text',receivedAt=stamp,attachments=[])]))
            action=self.path.split('client-mail/')[-1]
            auth={k:b[k] for k in ('v','leadsId','mailId','dealId','mailboxId','linkId','threadId','linkVersion')}
            auth.update(action=action.replace('/','.'),scope='client-mail:authorize',issuedAt=int(time.time()*1000),
                forRequestId=b['requestId'],requestId=str(uuid.uuid4()))
            path='/api/internal/v1/client-mail/authorize'
            secret=hmac.digest(leadsenv['P4_MAIL_KEY'].encode(),b'leads/authorize','sha256')
            signature=hmac.digest(secret,('POST\n'+path+'\n'+json.dumps(auth)).encode(),'sha256').hex()
            if request(path,payload=auth,extra={'x-pilot-signature':signature}).status!=200:
                return self.reply({},403)
            state=json.loads(mailbox.read_text())
            if action=='drafts/save':
                state['draft']=b
                mailbox.write_text(json.dumps(state))
                return self.reply(dict(draftId=uid(812),version=1))
            if action=='drafts/review':
                fields={k:state['draft'][k] for k in ('to','cc','bcc','subject','text')}
                return self.reply({**fields,'from':'partners@example.invalid','replyTo':'reply@example.invalid',
                    'attachments':[dict(id=uid(813),name='sample.txt')],'version':1,'reviewId':uid(814)})
            if action=='send' and b.get('confirmed') and b['attachmentIds']==[uid(813)]:
                state['count']+=1
                mailbox.write_text(json.dumps(state))
                return self.reply(dict(sendRequestId=b['sendRequestId'],deliveryId=uid(815),state='provider_accepted',sequence=1))
            self.reply({},403)
    mock=http.server.ThreadingHTTPServer(('127.0.0.1',3711),Mail)
    threading.Thread(target=mock.serve_forever,daemon=True).start()
    processes=[]
    def request(path, cookie='', payload=None, extra=None):
        headers={'Cookie':cookie,'Content-Type':'application/json',**(extra or {})}
        req=Request(base+path, None if payload is None else json.dumps(payload).encode(),headers)
        try:
            return opener.open(req,timeout=12)
        except HTTPError as e:
            return e
    def sign_in(n, password=None):
        response=request('/api/auth/login',payload=dict(email=members[n-1]['email'],password=password or individual[n]))
        assert response.status==200, ('login',response.status)
        return response.headers['Set-Cookie'].split(';')[0]
    try:
        for repo,port,env in [('.',3710,leadsenv)]:
            assert not any(f.name!='.env.example' for f in Path(repo).glob('.env*'))
            processes.append(subprocess.Popen(['node','node_modules/next/dist/bin/next','start','-H','127.0.0.1','-p',str(port)],
                cwd=repo,env=env,stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL))
        for _ in range(60):
            try:
                if request('/api/mail').status==410: break
            except OSError: pass
            time.sleep(.25)
        assert all(p.poll() is None for p in processes)
        s1=sign_in(1)
        s2=sign_in(2)
        path='/api/opportunities/'+uid(301)+'/email'
        assert request(path,s1).status==200
        assert request(path,s2).status==404
        assert request(path.replace(uid(301),uid(302)),s1).status==404
        with sync_playwright() as pw:
            browser=pw.chromium.launch(executable_path=os.getenv('CHROMIUM_PATH') or shutil.which('chromium'),headless=True,args=['--no-sandbox','--disable-background-networking'])
            ctx=browser.new_context(viewport={'width':1440,'height':980})
            ctx.route('**/*',lambda route:route.continue_() if route.request.url.startswith(base+'/') else route.abort())
            def session(cookie):
                name,value=cookie.split('=',1)
                ctx.add_cookies([dict(url=base,name=name,value=value,httpOnly=True)])
            session(s1)
            page=ctx.new_page()
            page.set_default_timeout(12000)
            def open_deal():
                page.goto(base,wait_until='domcontentloaded')
                page.locator('button.nav-item').filter(has_text='Pipeline').first.click()
                page.get_by_text('Fixture D1',exact=True).first.click()
                tab=page.get_by_role('group',name='Fixture D1',exact=True)
                tab.get_by_role('button',name='Email',exact=True).click()
            open_deal()
            page.get_by_text('Fixture inquiry',exact=True).wait_for()
            def click(label):
                page.get_by_role('button',name=label,exact=True).first.click()
            click('Workzone')
            click('Create Workzone project')
            page.get_by_text('Speech annotations',exact=True).wait_for()
            click('Confirm project creation')
            click('Refresh project 1')
            page.get_by_text('Next milestone · Review clips').wait_for()
            assert 'hidden rate' not in page.content()
            click('Draft milestone update')
            page.get_by_label('TO',exact=True).fill('client@example.invalid')
            click('Save in Mail and review')
            page.get_by_text('Attachments · sample.txt').wait_for()
            assert json.loads(mailbox.read_text())['count']==0
            click('Send version 1')
            page.get_by_role('status').filter(has_text='Accepted').first.wait_for()
            assert json.loads(mailbox.read_text())['count']==1
            click('Partnerships')
            click('Unlink conversation')
            click('Confirm unlink · keep original in Mail')
            page.get_by_text('Find a conversation').wait_for()
            assert request(path,s1).status==404
            assert 'client@example.invalid' not in (pilot/'leads.json').read_text()
            assert not (root/'blocked').exists()
            browser.close()
            print('Leads browser passed with local doubles. One simulated submission.')
    finally:
        for p in processes: p.terminate()
        for p in processes: p.wait(timeout=10)
        stub.shutdown()
        mock.shutdown()
