"""A DLNA TV small enough for tests: SSDP, a device description, and
AVTransport/RenderingControl over SOAP. It takes a URI, fetches it like a TV,
and reports playing. *delays* holds an action's reply back that many seconds,
like a TV that answers Play only once its stream has started."""

from __future__ import annotations

import socket
import threading
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from xml.etree import ElementTree as ET
from xml.sax.saxutils import escape

import httpx

# --- a DLNA TV: SSDP, device description, AVTransport/RenderingControl over SOAP ---

_SSDP_GROUP = ("239.255.255.250", 1900)
_ST = "urn:schemas-upnp-org:device:MediaRenderer:1"
_UDN = "uuid:fake-tv-0001"


def _scpd(
    actions: dict[str, list[tuple[str, str, str]]], variables: dict[str, str]
) -> str:
    """A service description: ``actions`` as name -> [(arg, in|out, variable)]."""
    acts = "".join(
        f"<action><name>{name}</name><argumentList>"
        + "".join(
            f"<argument><name>{a}</name><direction>{d}</direction>"
            f"<relatedStateVariable>{v}</relatedStateVariable></argument>"
            for a, d, v in args
        )
        + "</argumentList></action>"
        for name, args in actions.items()
    )
    vars_ = "".join(
        f'<stateVariable sendEvents="no"><name>{n}</name><dataType>{t}</dataType></stateVariable>'
        for n, t in variables.items()
    )
    return (
        '<?xml version="1.0"?><scpd xmlns="urn:schemas-upnp-org:service-1-0">'
        "<specVersion><major>1</major><minor>0</minor></specVersion>"
        f"<actionList>{acts}</actionList><serviceStateTable>{vars_}</serviceStateTable></scpd>"
    )


_AVT = _scpd(
    {
        "SetAVTransportURI": [
            ("InstanceID", "in", "A_ARG_TYPE_InstanceID"),
            ("CurrentURI", "in", "AVTransportURI"),
            ("CurrentURIMetaData", "in", "AVTransportURIMetaData"),
        ],
        "Play": [
            ("InstanceID", "in", "A_ARG_TYPE_InstanceID"),
            ("Speed", "in", "TransportPlaySpeed"),
        ],
        "Stop": [("InstanceID", "in", "A_ARG_TYPE_InstanceID")],
        "Pause": [("InstanceID", "in", "A_ARG_TYPE_InstanceID")],
        "Seek": [
            ("InstanceID", "in", "A_ARG_TYPE_InstanceID"),
            ("Unit", "in", "A_ARG_TYPE_SeekMode"),
            ("Target", "in", "A_ARG_TYPE_SeekTarget"),
        ],
        "GetTransportInfo": [
            ("InstanceID", "in", "A_ARG_TYPE_InstanceID"),
            ("CurrentTransportState", "out", "TransportState"),
            ("CurrentTransportStatus", "out", "TransportStatus"),
            ("CurrentSpeed", "out", "TransportPlaySpeed"),
        ],
        "GetPositionInfo": [
            ("InstanceID", "in", "A_ARG_TYPE_InstanceID"),
            ("Track", "out", "CurrentTrack"),
            ("TrackDuration", "out", "CurrentTrackDuration"),
            ("TrackMetaData", "out", "CurrentTrackMetaData"),
            ("TrackURI", "out", "CurrentTrackURI"),
            ("RelTime", "out", "RelativeTimePosition"),
            ("AbsTime", "out", "AbsoluteTimePosition"),
            ("RelCount", "out", "RelativeCounterPosition"),
            ("AbsCount", "out", "AbsoluteCounterPosition"),
        ],
        "GetMediaInfo": [
            ("InstanceID", "in", "A_ARG_TYPE_InstanceID"),
            ("NrTracks", "out", "NumberOfTracks"),
            ("MediaDuration", "out", "CurrentMediaDuration"),
            ("CurrentURI", "out", "AVTransportURI"),
            ("CurrentURIMetaData", "out", "AVTransportURIMetaData"),
            ("NextURI", "out", "NextAVTransportURI"),
            ("NextURIMetaData", "out", "NextAVTransportURIMetaData"),
            ("PlayMedium", "out", "PlaybackStorageMedium"),
            ("RecordMedium", "out", "RecordStorageMedium"),
            ("WriteStatus", "out", "RecordMediumWriteStatus"),
        ],
        "GetTransportSettings": [
            ("InstanceID", "in", "A_ARG_TYPE_InstanceID"),
            ("PlayMode", "out", "CurrentPlayMode"),
            ("RecQualityMode", "out", "CurrentRecordQualityMode"),
        ],
        "GetDeviceCapabilities": [
            ("InstanceID", "in", "A_ARG_TYPE_InstanceID"),
            ("PlayMedia", "out", "PossiblePlaybackStorageMedia"),
            ("RecMedia", "out", "PossibleRecordStorageMedia"),
            ("RecQualityModes", "out", "PossibleRecordQualityModes"),
        ],
        "GetCurrentTransportActions": [
            ("InstanceID", "in", "A_ARG_TYPE_InstanceID"),
            ("Actions", "out", "CurrentTransportActions"),
        ],
    },
    {
        "A_ARG_TYPE_InstanceID": "ui4",
        "AVTransportURI": "string",
        "AVTransportURIMetaData": "string",
        "TransportPlaySpeed": "string",
        "A_ARG_TYPE_SeekMode": "string",
        "A_ARG_TYPE_SeekTarget": "string",
        "TransportState": "string",
        "TransportStatus": "string",
        "CurrentTrack": "ui4",
        "CurrentTrackDuration": "string",
        "CurrentTrackMetaData": "string",
        "CurrentTrackURI": "string",
        "RelativeTimePosition": "string",
        "AbsoluteTimePosition": "string",
        "RelativeCounterPosition": "i4",
        "AbsoluteCounterPosition": "i4",
        "NumberOfTracks": "ui4",
        "CurrentMediaDuration": "string",
        "NextAVTransportURI": "string",
        "NextAVTransportURIMetaData": "string",
        "PlaybackStorageMedium": "string",
        "RecordStorageMedium": "string",
        "RecordMediumWriteStatus": "string",
        "CurrentPlayMode": "string",
        "CurrentRecordQualityMode": "string",
        "PossiblePlaybackStorageMedia": "string",
        "PossibleRecordStorageMedia": "string",
        "PossibleRecordQualityModes": "string",
        "CurrentTransportActions": "string",
    },
)
_RC = _scpd(
    {
        "GetVolume": [
            ("InstanceID", "in", "A_ARG_TYPE_InstanceID"),
            ("Channel", "in", "A_ARG_TYPE_Channel"),
            ("CurrentVolume", "out", "Volume"),
        ],
        "SetVolume": [
            ("InstanceID", "in", "A_ARG_TYPE_InstanceID"),
            ("Channel", "in", "A_ARG_TYPE_Channel"),
            ("DesiredVolume", "in", "Volume"),
        ],
        "GetMute": [
            ("InstanceID", "in", "A_ARG_TYPE_InstanceID"),
            ("Channel", "in", "A_ARG_TYPE_Channel"),
            ("CurrentMute", "out", "Mute"),
        ],
        "SetMute": [
            ("InstanceID", "in", "A_ARG_TYPE_InstanceID"),
            ("Channel", "in", "A_ARG_TYPE_Channel"),
            ("DesiredMute", "in", "Mute"),
        ],
    },
    {
        "A_ARG_TYPE_InstanceID": "ui4",
        "A_ARG_TYPE_Channel": "string",
        "Volume": "ui2",
        "Mute": "boolean",
    },
)
_CM = _scpd(
    {
        "GetProtocolInfo": [
            ("Source", "out", "SourceProtocolInfo"),
            ("Sink", "out", "SinkProtocolInfo"),
        ]
    },
    {"SourceProtocolInfo": "string", "SinkProtocolInfo": "string"},
)


def _device_xml(base: str) -> str:
    def service(kind: str) -> str:
        return (
            f"<service><serviceType>urn:schemas-upnp-org:service:{kind}:1</serviceType>"
            f"<serviceId>urn:upnp-org:serviceId:{kind}</serviceId>"
            f"<SCPDURL>{base}/{kind}.xml</SCPDURL><controlURL>{base}/{kind}/control</controlURL>"
            f"<eventSubURL>{base}/{kind}/event</eventSubURL></service>"
        )

    return (
        '<?xml version="1.0"?><root xmlns="urn:schemas-upnp-org:device-1-0">'
        "<specVersion><major>1</major><minor>0</minor></specVersion><device>"
        f"<deviceType>{_ST}</deviceType><friendlyName>Fake TV</friendlyName>"
        "<manufacturer>sestudio tests</manufacturer><modelName>FakeTV</modelName>"
        f"<UDN>{_UDN}</UDN><serviceList>{service('AVTransport')}{service('RenderingControl')}{service('ConnectionManager')}</serviceList>"
        "</device></root>"
    )


class FakeTv:
    """What a DLNA renderer does: answers SSDP, takes a URI, fetches it, reports playing."""

    def __init__(
        self,
        ip: str,
        port: int = 18900,
        ssdp: bool = True,
        delays: dict[str, float] | None = None,
    ):
        self.ip, self.port = ip, port
        self.delays = delays or {}
        self.uri = self.metadata = ""
        self.state = "STOPPED"
        self.started = 0.0
        self.fetched: dict = {}
        self.volume, self.mute = 50, False
        self.calls: list[str] = []
        tv = self

        class Handler(BaseHTTPRequestHandler):
            def log_message(self, *a):  # quiet
                pass

            def _send(self, body: str, ctype="text/xml; charset=utf-8", status=200):
                data = body.encode()
                self.send_response(status)
                self.send_header("Content-Type", ctype)
                self.send_header("Content-Length", str(len(data)))
                self.end_headers()
                self.wfile.write(data)

            def do_GET(self):
                docs = {
                    "/device.xml": _device_xml(""),
                    "/AVTransport.xml": _AVT,
                    "/RenderingControl.xml": _RC,
                    "/ConnectionManager.xml": _CM,
                }
                if self.path in docs:
                    self._send(docs[self.path])
                else:
                    self._send("", status=404)

            def do_POST(self):
                body = self.rfile.read(int(self.headers.get("Content-Length", 0)))
                action = self.headers.get("SOAPACTION", "").strip('"').split("#")[-1]
                service = self.path.split("/")[1]
                tv.calls.append(action)
                args = {}
                root = ET.fromstring(body)
                for el in root.iter():
                    if el.tag.endswith(f"}}{action}") or el.tag == action:
                        args = {
                            child.tag.split("}")[-1]: (child.text or "") for child in el
                        }
                out = tv.handle(action, args)
                time.sleep(tv.delays.get(action, 0))
                inner = "".join(f"<{k}>{escape(v)}</{k}>" for k, v in out.items())
                ns = f"urn:schemas-upnp-org:service:{service}:1"
                self._send(
                    '<?xml version="1.0"?><s:Envelope xmlns:s="http://schemas.xmlsoap.org/soap/envelope/" '
                    's:encodingStyle="http://schemas.xmlsoap.org/soap/encoding/"><s:Body>'
                    f'<u:{action}Response xmlns:u="{ns}">{inner}</u:{action}Response></s:Body></s:Envelope>'
                )

        self.httpd = ThreadingHTTPServer(("0.0.0.0" if ssdp else ip, port), Handler)
        self.port = self.httpd.server_address[1]  # port 0 picks a free one
        threading.Thread(
            target=self.httpd.serve_forever, args=(0.01,), daemon=True
        ).start()
        if ssdp:
            threading.Thread(target=self._ssdp, daemon=True).start()

    @property
    def location(self) -> str:
        return f"http://{self.ip}:{self.port}/device.xml"

    def _ssdp(self) -> None:
        sock = socket.socket(socket.AF_INET, socket.SOCK_DGRAM, socket.IPPROTO_UDP)
        sock.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
        sock.bind(("", _SSDP_GROUP[1]))
        mreq = socket.inet_aton(_SSDP_GROUP[0]) + socket.inet_aton("0.0.0.0")
        sock.setsockopt(socket.IPPROTO_IP, socket.IP_ADD_MEMBERSHIP, mreq)
        sock.settimeout(1)
        while True:
            try:
                data, addr = sock.recvfrom(4096)
            except socket.timeout:
                continue
            except OSError:
                return
            if b"M-SEARCH" in data and (_ST.encode() in data or b"ssdp:all" in data):
                reply = (
                    "HTTP/1.1 200 OK\r\nCACHE-CONTROL: max-age=1800\r\nEXT:\r\n"
                    f"LOCATION: {self.location}\r\nSERVER: FakeTV/1.0 UPnP/1.0\r\n"
                    f"ST: {_ST}\r\nUSN: {_UDN}::{_ST}\r\n\r\n"
                )
                sock.sendto(reply.encode(), addr)

    def _position(self) -> str:
        s = int(time.time() - self.started) if self.state == "PLAYING" else 0
        return f"0:00:{min(s, 4):02d}"

    def handle(self, action: str, args: dict) -> dict:
        if action == "SetAVTransportURI":
            self.uri = args.get("CurrentURI", "")
            self.metadata = args.get("CurrentURIMetaData", "")
            self.state = "STOPPED"
            threading.Thread(target=self._fetch, daemon=True).start()
        elif action == "Play":
            self.state, self.started = "PLAYING", time.time()
        elif action == "Stop":
            self.state = "STOPPED"
        elif action == "Pause":
            self.state = "PAUSED_PLAYBACK"
        elif action == "SetVolume":
            self.volume = int(args.get("DesiredVolume", 50))
        elif action == "SetMute":
            self.mute = args.get("DesiredMute", "0") in ("1", "true")
        elif action == "GetTransportInfo":
            return {
                "CurrentTransportState": self.state,
                "CurrentTransportStatus": "OK",
                "CurrentSpeed": "1",
            }
        elif action == "GetPositionInfo":
            return {
                "Track": "1",
                "TrackDuration": "0:00:04",
                "TrackMetaData": "",
                "TrackURI": self.uri,
                "RelTime": self._position(),
                "AbsTime": self._position(),
                "RelCount": "0",
                "AbsCount": "0",
            }
        elif action == "GetMediaInfo":
            return {
                "NrTracks": "1",
                "MediaDuration": "0:00:04",
                "CurrentURI": self.uri,
                "CurrentURIMetaData": "",
                "NextURI": "",
                "NextURIMetaData": "",
                "PlayMedium": "NETWORK",
                "RecordMedium": "NOT_IMPLEMENTED",
                "WriteStatus": "NOT_IMPLEMENTED",
            }
        elif action == "GetVolume":
            return {"CurrentVolume": str(self.volume)}
        elif action == "GetMute":
            return {"CurrentMute": "1" if self.mute else "0"}
        elif action == "GetProtocolInfo":
            return {
                "Source": "",
                "Sink": "http-get:*:video/mp4:*,http-get:*:video/mpeg:*",
            }
        elif action == "GetTransportSettings":
            return {"PlayMode": "NORMAL", "RecQualityMode": "NOT_IMPLEMENTED"}
        elif action == "GetDeviceCapabilities":
            return {
                "PlayMedia": "NETWORK",
                "RecMedia": "NOT_IMPLEMENTED",
                "RecQualityModes": "NOT_IMPLEMENTED",
            }
        elif action == "GetCurrentTransportActions":
            return {"Actions": "Play,Stop,Pause,Seek"}
        return {}

    def _fetch(self) -> None:
        """Like a TV: a ranged GET of the URI it was given."""
        try:
            with httpx.stream(
                "GET", self.uri, headers={"Range": "bytes=0-"}, timeout=30
            ) as r:
                body = b"".join(r.iter_bytes())
                self.fetched = {
                    "status": r.status_code,
                    "type": r.headers.get("content-type", ""),
                    "bytes": body,
                }
        except Exception as exc:  # noqa: BLE001
            self.fetched = {"error": str(exc)}

    def close(self) -> None:
        self.httpd.shutdown()
