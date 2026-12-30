import importlib.util, pathlib, unittest, socket, subprocess
from unittest.mock import patch
p=pathlib.Path(__file__).resolve().parents[1]/"tools/homepage-recheck.py"
spec=importlib.util.spec_from_file_location("recheck",p);m=importlib.util.module_from_spec(spec);spec.loader.exec_module(m)
class Recheck(unittest.TestCase):
    def test_root(self):
        self.assertEqual(m.root_host("https://www.example.com"),"www.example.com")
        for x in ["http://example.com","https://example.com/video.mp4","https://example.com/?token=x","https://x@y.com","https://127.0.0.1","https://[::1]","https://host.local","https://example.com:8080","https://example.com/#x"]:
            self.assertIsNone(m.root_host(x),x)
    def test_dns(self):
        def resolver(ip):return lambda *a,**k:[(socket.AF_INET,socket.SOCK_STREAM,0,"",(ip,443))]
        self.assertEqual(m.public_addresses("example.com",resolver("8.8.8.8")),["8.8.8.8"])
        for ip in ["127.0.0.1","169.254.169.254","10.0.0.1","224.0.0.1","192.168.1.1","::1"]:
            with self.assertRaises(ValueError):m.public_addresses("example.com",resolver(ip))
    def test_codes(self):
        for c,s in [(200,"reachable"),(301,"redirect"),(403,"restricted"),(404,"missing"),(410,"missing"),(405,"head-unsupported"),(429,"temporary-error"),(500,"temporary-error"),(None,"network-error")]:
            self.assertEqual(m.classify(c),s)
    def test_managed_proxy_head_only(self):
        env={"CODEX_NETWORK_PROXY_ACTIVE":"1","HTTPS_PROXY":"http://proxy.example"}
        with patch.dict(m.os.environ,{},clear=True),patch.object(m.subprocess,"run") as run:
            self.assertEqual(m.managed_proxy_probe("www.example.com")["status"],"skipped-proxy-unavailable")
            run.assert_not_called()
        with patch.dict(m.os.environ,env,clear=True),patch.object(m.subprocess,"run",return_value=subprocess.CompletedProcess([],0,"301","")) as run:
            self.assertEqual(m.managed_proxy_probe("www.example.com"),{"http":301,"status":"redirect"})
            args=run.call_args.args[0]
            self.assertIn("-I",args)
            self.assertNotIn("-L",args)
            self.assertNotIn("--noproxy",args)
            self.assertEqual(m.managed_proxy_probe("www.example.com/video.mp4")["status"],"skipped-not-https-homepage")
    def test_dedup_and_scope(self):
        rows=[{"source":"one","order":0,"url":"https://example.com","http":"404","exit":0},
              {"source":"one","order":1,"url":"https://example.org","http":"200","exit":0},
              {"source":"two","order":0,"url":"https://example.com/","http":"403","exit":0},
              {"source":"three","order":0,"url":"https://example.net","http":"200","exit":0},
              {"source":"four","order":0,"url":"https://example.net/video.mp4","http":"403","exit":0}]
        calls=[]
        def probe(host):calls.append(host);return {"status":"reachable","http":200}
        report=m.build_report({"results":rows},probe)
        self.assertEqual(sorted(calls),["example.com","example.org"])
        self.assertEqual(report["sourceCount"],3)
        self.assertEqual(report["previouslyFlaggedNowReachable"],2)
        self.assertEqual(report["primaryStatusCounts"]["skipped-not-https-homepage"],1)
        self.assertNotIn("https://",str(report))
if __name__=="__main__":unittest.main()
