"""Checks submitted listings and saves allow / flag / block.

Run it next to the app:
    SUPABASE_URL=... SUPABASE_SERVICE_ROLE_KEY=... python3 worker.py
"""
import os
import threading
import time
from http.server import BaseHTTPRequestHandler, HTTPServer
from io import BytesIO

from supabase import create_client

from listing_check import moderate_listing

BUCKET = "listing-photos"
WAIT_SECONDS = 10

client = create_client(os.environ["SUPABASE_URL"], os.environ["SUPABASE_SERVICE_ROLE_KEY"])


def check(listing):
    photos = [BytesIO(client.storage.from_(BUCKET).download(path)) for path in listing["photo_paths"]]
    result = moderate_listing(listing["title"] or "", listing["description"] or "", photos)
    reason = "; ".join(result["reasons"]) or None
    client.rpc("save_moderation_result", {
        "p_id": listing["id"],
        "p_decision": result["decision"],
        "p_reason": reason,
    }).execute()
    print(f"{result['decision'].upper():<6} {listing['title']!r}  {reason or ''}")


class Health(BaseHTTPRequestHandler):
    def do_GET(self):
        self.send_response(200)
        self.end_headers()
        self.wfile.write(b"moderation worker running\n")

    def log_message(self, *args):
        pass


def serve_health():
    """Hosts like Hugging Face expect a web page. Only runs when PORT is set."""
    port = os.environ.get("PORT")
    if port:
        server = HTTPServer(("", int(port)), Health)
        threading.Thread(target=server.serve_forever, daemon=True).start()


def main():
    serve_health()
    print("Moderation worker running. Ctrl+C to stop.")
    while True:
        try:
            listings = client.rpc("listings_to_moderate").execute().data
        except Exception as e:
            # Supabase is unreachable or not set up yet. Wait and try again.
            print(f"ERROR  could not fetch listings: {e}")
            listings = []
        for listing in listings:
            try:
                check(listing)
            except Exception as e:
                # The listing stays pending and is tried again next round.
                print(f"ERROR  {listing['id']}: {e}")
        time.sleep(WAIT_SECONDS)


if __name__ == "__main__":
    main()
