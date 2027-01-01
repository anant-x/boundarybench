"""Build a portable evidence viewer. No CDN, remote API, or database needed."""

from pathlib import Path
import json

root = Path(__file__).parent
source = root / "report.json"
template = (root / "viewer.html").read_text()
payload = json.dumps(json.loads(source.read_text())).replace("<", r"\u003c")
temp = root / "index.tmp"
temp.write_text(template.replace("/*DATA*/null", payload))
temp.replace(root / "index.html")
