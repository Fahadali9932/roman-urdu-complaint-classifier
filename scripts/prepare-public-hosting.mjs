// Build-only public metadata candidate. This script cannot deploy or create resources.
import { promises as fs } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { loadEnv } from 'vite';
import { staticSecurityHeaderLines } from './security-headers.ts';
import { getPortalMetadata, normalizeCitizenOrigin, PUBLIC_CITIZEN_PATHS } from '../src/services/portalMetadata.ts';

const escape = value => String(value).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;').replace(/'/g,'&#39;');
const privateRobots = 'noindex,nofollow,noarchive';
const safeOrigin = value => {
  const origin = normalizeCitizenOrigin(value);
  if (!origin || !/^[a-z0-9-]+(?:\.[a-z0-9-]+)+$/i.test(new URL(origin).hostname) ||
      /(?:^|\.)localhost$/i.test(new URL(origin).hostname)) throw new Error('An explicit HTTPS citizen hostname is required.');
  return origin;
};

export function publicHostingPlan(shell, value, backendUrl = '') {
  const origin=safeOrigin(value);
  if (!/<meta\s+name="robots"\s+content="noindex,nofollow,noarchive"\s*\/?\s*>/i.test(shell)) throw new Error('Expected the default noindex build shell.');
  if (!/<title>[^<]*<\/title>/i.test(shell) || !/<\/head>/i.test(shell) || !/<\/body>/i.test(shell)) throw new Error('Invalid build HTML.');
  const files={};
  const headerRules=['/*','  X-Robots-Tag: noindex, nofollow, noarchive', ...staticSecurityHeaderLines(backendUrl)];
  for (const route of PUBLIC_CITIZEN_PATHS) {
    const m=getPortalMetadata(route,origin);
    if (!m.isPublic || !m.canonicalUrl || m.robots===privateRobots) throw new Error('Invalid public metadata route.');
    let html=shell.replace(/<title>[^<]*<\/title>/i,'<title>'+escape(m.title)+'</title>');
    // Remove only metadata owned by this generator; preserve unrelated head resources.
    html=html.replace(/<meta\b[^>]*(?:name|property)="(?:description|robots|og:title|og:description|og:url|twitter:title|twitter:description)"[^>]*>/gi,'');
    html=html.replace(/<link\b[^>]*rel="canonical"[^>]*>/gi,'');
    const tags=[
      ['name','description',m.description],['name','robots',m.robots],
      ['property','og:title',m.title],['property','og:description',m.description],['property','og:url',m.canonicalUrl],
      ['name','twitter:title',m.title],['name','twitter:description',m.description],
    ].map(([attr,key,content])=>'<meta '+attr+'="'+key+'" content="'+escape(content)+'" />').join('\n');
    html=html.replace(/<\/head>/i,tags+'\n<link rel="canonical" href="'+escape(m.canonicalUrl)+'" />\n</head>');
    // A truthful accessible fallback for visitors without JS; not full prerendered content.
    const links=PUBLIC_CITIZEN_PATHS.map(r=>'<li><a href="'+escape(r)+'">'+escape(getPortalMetadata(r,origin).title.split(' | ')[0])+'</a></li>').join('');
    html=html.replace(/<\/body>/i,'<noscript><main><h1>'+escape(m.title)+'</h1><p>'+escape(m.description)+'</p><p>This student project requires JavaScript to use complaint submission and tracking.</p><nav aria-label="Citizen information"><ul>'+links+'</ul></nav></main></noscript>\n</body>');
    files[route==='/'?'index.html':route.slice(1)+'.html']=html;
    // Absolute host rules detach default noindex only for the exact approved origin and public route.
    headerRules.push('',origin+route,'  ! X-Robots-Tag','  X-Robots-Tag: index, follow, max-image-preview:large');
  }
  const sitemap='<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n'+PUBLIC_CITIZEN_PATHS.map(r=>'  <url><loc>'+escape(origin+r)+'</loc></url>').join('\n')+'\n</urlset>\n';
  files['sitemap.xml']=sitemap;
  files['robots.txt']='User-agent: *\nAllow: /\nSitemap: '+origin+'/sitemap.xml\n';
  files['_headers']=headerRules.join('\n')+'\n';
  return files;
}

async function main() {
  const [flag, origin, approval] = process.argv.slice(2);
  if (flag!=='--origin' || approval!=='--prepare-only' || process.argv.length!==5) throw new Error('Usage: node scripts/prepare-public-hosting.mjs --origin https://approved-host --prepare-only');
  const validated=safeOrigin(origin);
  if (normalizeCitizenOrigin(process.env.VITE_PUBLIC_CITIZEN_ORIGIN)!==validated) throw new Error('Build must use the same VITE_PUBLIC_CITIZEN_ORIGIN. Rebuild explicitly before preparing.');
  const dist=path.resolve('dist'), target=path.resolve('dist-public-candidate');
  const shell=await fs.readFile(path.join(dist,'index.html'),'utf8');
  const backendUrl = loadEnv('production', process.cwd(), 'VITE_SUPABASE_URL').VITE_SUPABASE_URL;
  if (!backendUrl) throw new Error('VITE_SUPABASE_URL is required for hosting security headers.');
  const plan=publicHostingPlan(shell,validated,backendUrl);
  try {
    await fs.stat(target);
    throw new Error('Destination ' + target + ' already exists. Remove it before preparing.');
  } catch (err) {
    if (err.code !== 'ENOENT') throw err;
  }
  await fs.cp(dist,target,{recursive:true,force:false});
  for (const [file,contents] of Object.entries(plan)) await fs.writeFile(path.join(target,file),contents,'utf8');
  console.log('Prepared public hosting candidate for '+validated+'; no network writes, deployment, or indexing requested.');
}
if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) await main();
