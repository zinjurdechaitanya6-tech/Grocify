import http from 'node:http';
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { extname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('.', import.meta.url));
const dataDir = join(root, 'data');
const dbPath = join(dataDir, 'pantry.json');
const port = process.env.PORT || 3000;
const host = process.env.HOST || '0.0.0.0';
const seed = {
  items: [
    {id:'1',name:'Whole milk',category:'Dairy',quantity:1,unit:'carton',threshold:2,expiry:'2026-12-08',emoji:'🥛',updatedAt:Date.now()},
    {id:'2',name:'Avocados',category:'Produce',quantity:3,unit:'pieces',threshold:2,expiry:'2026-12-06',emoji:'🥑',updatedAt:Date.now()},
    {id:'3',name:'Sourdough bread',category:'Bakery',quantity:1,unit:'loaf',threshold:1,expiry:'2026-12-07',emoji:'🍞',updatedAt:Date.now()},
    {id:'4',name:'Free-range eggs',category:'Dairy',quantity:6,unit:'pieces',threshold:4,expiry:'2026-12-18',emoji:'🥚',updatedAt:Date.now()},
    {id:'5',name:'Baby spinach',category:'Produce',quantity:1,unit:'bag',threshold:1,expiry:'2026-12-05',emoji:'🥬',updatedAt:Date.now()},
    {id:'6',name:'Cherry tomatoes',category:'Produce',quantity:2,unit:'pints',threshold:1,expiry:'2026-12-11',emoji:'🍅',updatedAt:Date.now()},
    {id:'7',name:'Pasta',category:'Pantry',quantity:3,unit:'packs',threshold:1,expiry:'2027-06-01',emoji:'🍝',updatedAt:Date.now()},
    {id:'8',name:'Olive oil',category:'Pantry',quantity:1,unit:'bottle',threshold:1,expiry:'2027-08-01',emoji:'🫒',updatedAt:Date.now()},
    {id:'9',name:'Rolled oats',category:'Pantry',quantity:1,unit:'bag',threshold:1,expiry:'2027-03-12',emoji:'🌾',updatedAt:Date.now()},
    {id:'10',name:'Parmesan',category:'Dairy',quantity:0.5,unit:'block',threshold:1,expiry:'2026-12-15',emoji:'🧀',updatedAt:Date.now()}
  ],
  list: [
    {id:'l1',name:'Bananas',quantity:'6',checked:false,addedBy:'You'},
    {id:'l2',name:'Oat milk',quantity:'2 cartons',checked:false,addedBy:'Maya'},
    {id:'l3',name:'Dish soap',quantity:'1',checked:true,addedBy:'You'}
  ],
  activity: [{id:'a1',text:'Maya added Oat milk to the list',time:Date.now()-3600000,icon:'🛒'},{id:'a2',text:'You used 1 avocado',time:Date.now()-7200000,icon:'🥑'},{id:'a3',text:'Restock reminder for Whole milk',time:Date.now()-86400000,icon:'🔔'}]
};
await mkdir(dataDir,{recursive:true});
let db;
try { db=JSON.parse(await readFile(dbPath,'utf8')); } catch { db=seed; await save(); }
async function save(){ await writeFile(dbPath,JSON.stringify(db,null,2)); }
const json=(res,status,obj)=>{res.writeHead(status,{'Content-Type':'application/json','Access-Control-Allow-Origin':'*'});res.end(JSON.stringify(obj));};
const server=http.createServer(async(req,res)=>{
  if(req.method==='OPTIONS'){res.writeHead(204,{'Access-Control-Allow-Origin':'*','Access-Control-Allow-Methods':'GET,POST,PUT,DELETE,OPTIONS','Access-Control-Allow-Headers':'Content-Type'});return res.end();}
  const url=new URL(req.url,`http://${req.headers.host}`);
  if(url.pathname.startsWith('/api/')){
    let body={}; if(!['GET','DELETE'].includes(req.method)){try{body=JSON.parse(await new Promise((resolve,reject)=>{let d='';req.on('data',c=>d+=c);req.on('end',()=>resolve(d||'{}'));req.on('error',reject)}));}catch{return json(res,400,{error:'Invalid JSON'});}}
    if(url.pathname==='/api/state'&&req.method==='GET')return json(res,200,db);
    if(url.pathname==='/api/items'&&req.method==='POST'){
      const item={id:crypto.randomUUID(),...body,quantity:Number(body.quantity)||0,threshold:Number(body.threshold)||1,updatedAt:Date.now()};db.items.unshift(item);await save();return json(res,201,item);
    }
    const itemMatch=url.pathname.match(/^\/api\/items\/([^/]+)$/);
    if(itemMatch){const i=db.items.findIndex(x=>x.id===itemMatch[1]);if(req.method==='PUT'&&i>=0){db.items[i]={...db.items[i],...body,updatedAt:Date.now()};await save();return json(res,200,db.items[i]);}if(req.method==='DELETE'&&i>=0){db.items.splice(i,1);await save();return json(res,200,{ok:true});}}
    if(url.pathname==='/api/list'&&req.method==='POST'){const entry={id:crypto.randomUUID(),checked:false,addedBy:'You',...body};db.list.unshift(entry);await save();return json(res,201,entry);}
    const listMatch=url.pathname.match(/^\/api\/list\/([^/]+)$/);
    if(listMatch){const i=db.list.findIndex(x=>x.id===listMatch[1]);if(req.method==='PUT'&&i>=0){db.list[i]={...db.list[i],...body};await save();return json(res,200,db.list[i]);}if(req.method==='DELETE'&&i>=0){db.list.splice(i,1);await save();return json(res,200,{ok:true});}}
    if(url.pathname==='/api/activity'&&req.method==='POST'){const a={id:crypto.randomUUID(),time:Date.now(),...body};db.activity.unshift(a);db.activity=db.activity.slice(0,20);await save();return json(res,201,a);}
    return json(res,404,{error:'Not found'});
  }
  const path=url.pathname==='/'?'index.html':normalize(decodeURIComponent(url.pathname)).replace(/^([/\\])+/, '');
  const file=join(root,'public',path);if(!file.startsWith(join(root,'public')))return json(res,403,{error:'Forbidden'});
  try{const contents=await readFile(file);const types={'.html':'text/html','.css':'text/css','.js':'text/javascript','.json':'application/json','.webmanifest':'application/manifest+json','.svg':'image/svg+xml'};res.writeHead(200,{'Content-Type':types[extname(file)]||'application/octet-stream'});res.end(contents);}catch{res.writeHead(404);res.end('Not found');}
});
server.listen(port,host,()=>console.log(`Grocify running at http://localhost:${port}`));
