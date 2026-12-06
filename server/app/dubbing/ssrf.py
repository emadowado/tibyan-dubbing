"""Reject URLs that must never be fetched (SSRF)."""
import ipaddress
import socket
from urllib.parse import urlparse

class UnsafeURL(Exception):
    def __init__(self, code: str = "bad_url"):
        self.code = code
        super().__init__(code)


_BLOCKED_HOSTS = {"localhost", "localhost.localdomain", "metadata.google.internal"}


def _bad_ip(raw: str) -> bool:
    try:
        ip = ipaddress.ip_address(raw)
    except ValueError:
        return False
    return bool(
        ip.is_private or ip.is_loopback or ip.is_link_local or ip.is_reserved
        or ip.is_multicast or ip.is_unspecified
    )


def check_url(url: str) -> str:
    """Return the URL if it is a public http(s) address. Raise UnsafeURL otherwise."""
    if not url or len(url) > 2000:
        raise UnsafeURL("bad_url")
    parsed = urlparse(url.strip())
    if parsed.scheme not in ("http", "https") or not parsed.hostname:
        raise UnsafeURL("bad_url")
    host = parsed.hostname.lower().rstrip(".")
    if host in _BLOCKED_HOSTS or host.endswith(".local") or host.endswith(".internal"):
        raise UnsafeURL("blocked_url")
    if _bad_ip(host):
        raise UnsafeURL("blocked_url")
    try:
        infos = socket.getaddrinfo(host, parsed.port or (443 if parsed.scheme == "https" else 80), type=socket.SOCK_STREAM)
    except socket.gaierror:
        raise UnsafeURL("bad_url") from None
    ips = {item[4][0] for item in infos}
    if not ips or any(_bad_ip(ip.split("%")[0]) for ip in ips):
        raise UnsafeURL("blocked_url")
    return url.strip()
