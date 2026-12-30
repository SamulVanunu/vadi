#!/usr/bin/env python3
"""Recheck existing HTTPS homepages, not media URLs. Never follow redirects."""
import argparse, collections, concurrent.futures, datetime, http.client, ipaddress, json, pathlib, re, socket, ssl, tempfile, os, subprocess
from urllib.parse import urlsplit

ROOT=pathlib.Path(__file__).resolve().parents[1]
HOST=re.compile(r"(?=.{1,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z][a-z0-9-]{1,62}$",re.I)
ID=re.compile(r"[a-zA-Z0-9._:-]{1,128}")

def classify(code):
    if code is None: return "network-error"
    if 200<=code<300: return "reachable"
    if 300<=code<400: return "redirect"
    if code in (401,403,451): return "restricted"
    if code in (404,410): return "missing"
    if code==405: return "head-unsupported"
    if code in (408,425,429) or code>=500: return "temporary-error"
    return "unknown"

def root_host(url):
    try:
        if not isinstance(url,str) or len(url)>300: return None
        p=urlsplit(url)
        if p.scheme!="https" or p.username is not None or p.password is not None or p.port not in (None,443): return None
        if p.path not in ("","/") or p.query or p.fragment: return None
        host=p.hostname
        if not host or not HOST.fullmatch(host): return None
        if host.lower().endswith((".local",".localhost",".internal",".test",".invalid",".example",".onion")): return None
        return host.lower()
    except ValueError:return None

def public_addresses(host,resolver=socket.getaddrinfo):
    rows=resolver(host,443,type=socket.SOCK_STREAM)
    ips=list(dict.fromkeys(x[4][0] for x in rows))
    if not ips or any(not ipaddress.ip_address(x).is_global or ipaddress.ip_address(x).is_multicast for x in ips): raise ValueError("non-public DNS result")
    return ips

class PinnedHTTPS(http.client.HTTPSConnection):
    def __init__(self,host,ip):
        super().__init__(host,443,timeout=5,context=ssl.create_default_context())
        self.ip=ip
    def connect(self):
        raw=socket.create_connection((self.ip,443),timeout=self.timeout)
        try: self.sock=self._context.wrap_socket(raw,server_hostname=self.host)
        except BaseException: raw.close();raise

def probe(host):
    try: ips=public_addresses(host)
    except ValueError:return {"status":"skipped-non-public","http":None}
    except (socket.gaierror,OSError):return {"status":"network-error","http":None}
    # Prefer IPv4 for consistent CI connectivity; do not retry or follow redirects.
    ip=next((x for x in ips if ":" not in x),ips[0])
    conn=PinnedHTTPS(host,ip)
    try:
        conn.request("HEAD","/",headers={"User-Agent":"VadiSourceHealth/1.0 (homepage HEAD only)","Accept":"*/*","Connection":"close"})
        r=conn.getresponse()
        return {"http":r.status,"status":classify(r.status)}
    except (OSError,http.client.HTTPException,ValueError):return {"status":"network-error","http":None}
    finally:conn.close()

def managed_proxy_probe(host):
    # The cloud's approved network proxy owns DNS and egress. Never disable it.
    if not os.environ.get("CODEX_NETWORK_PROXY_ACTIVE") or not (os.environ.get("HTTPS_PROXY") or os.environ.get("https_proxy")):
        return {"status":"skipped-proxy-unavailable","http":None}
    if root_host("https://"+host)!=host:return {"status":"skipped-not-https-homepage","http":None}
    try:
        result=subprocess.run(["curl","-q","-sS","-I","--proto","=https","--max-redirs","0",
          "--connect-timeout","3","--max-time","6","-o",os.devnull,"-w","%{http_code}","https://"+host+"/"],
          capture_output=True,text=True,timeout=8,check=False)
        if result.returncode!=0 or not result.stdout.strip().isdigit():return {"status":"network-error","http":None}
        code=int(result.stdout.strip())
        if not 100<=code<=599:return {"status":"network-error","http":None}
        return {"http":code,"status":classify(code)}
    except (OSError,subprocess.TimeoutExpired):return {"status":"network-error","http":None}

def build_report(audit,probe_fn=probe,all_sources=False):
    rows=audit.get("results")
    if not isinstance(rows,list) or len(rows)>10000:raise ValueError("Invalid audit")
    flagged=set()
    for row in rows:
        if not ID.fullmatch(str(row.get("source",""))) or type(row.get("order")) is not int or row["order"]<0:raise ValueError("Invalid record")
        if all_sources or row["order"]==0 and (row.get("exit")!=0 or classify(int(row["http"]))!="reachable"):flagged.add(row["source"])
    selected=[row for row in rows if row["source"] in flagged]
    hosts=sorted({h for r in selected if (h:=root_host(r.get("url")))})
    if len(hosts)>400:raise ValueError("Too many hosts")
    with concurrent.futures.ThreadPoolExecutor(max_workers=8) as ex:
        observations=dict(zip(hosts,ex.map(probe_fn,hosts)))
    output=[]
    for row in selected:
        host=root_host(row.get("url"))
        result=observations.get(host,{"status":"skipped-not-https-homepage","http":None})
        output.append({"source":row["source"],"order":row["order"],"previousStatus":classify(int(row["http"])) if row.get("exit")==0 else "network-error",**result})
    primary=[r for r in output if r["order"]==0]
    counts=collections.Counter(r["status"] for r in primary)
    return {"schema":1,"checkedAt":datetime.datetime.now(datetime.timezone.utc).isoformat(),"method":"HTTPS homepage HEAD; no redirects, bodies, provider code or media",
            "sourceCount":len(flagged),"distinctHomepages":len(hosts),"recordCount":len(output),
            "primaryStatusCounts":dict(counts),"previouslyFlaggedNowReachable":sum(1 for r in primary if r["previousStatus"]!="reachable" and r["status"]=="reachable"),
            "records":output,"note":"Homepage reachability only. No access bypass, playback tests, source URL changes, or backup activation."}

def main():
    parser=argparse.ArgumentParser()
    parser.add_argument("--input",type=pathlib.Path,default=ROOT/"tests/http-audit-all-2026-12-30.json")
    parser.add_argument("--output",type=pathlib.Path,required=True)
    parser.add_argument("--all",action="store_true",help="Include previously reachable sources too")
    parser.add_argument("--managed-proxy",action="store_true",help="Use only an already configured managed cloud network proxy")
    args=parser.parse_args()
    report=build_report(json.loads(args.input.read_text()),probe_fn=managed_proxy_probe if args.managed_proxy else probe,all_sources=args.all)
    report["transport"]="managed-network-proxy" if args.managed_proxy else "public-DNS-pinned-TLS"
    args.output.parent.mkdir(parents=True,exist_ok=True)
    with tempfile.NamedTemporaryFile(mode="w",dir=args.output.parent,delete=False,encoding="utf-8") as f:
        tmp=f.name
        json.dump(report,f,indent=2);f.write("\n")
    try:os.replace(tmp,args.output)
    finally:
        if os.path.exists(tmp):os.unlink(tmp)
    print(json.dumps({k:v for k,v in report.items() if k!="records"},ensure_ascii=False))
if __name__=="__main__":main()
