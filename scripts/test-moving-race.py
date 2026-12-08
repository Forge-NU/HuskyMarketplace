"""Reproduce a withdrawal committed while an owner waits to select a helper.

Synthetic fixtures stay in the named local Supabase container. No hosted
connection, service key, or real account is used.
"""
import json
import os
import re
import subprocess
import time
import uuid

container = os.environ.get("HUSKY_TEST_DB_CONTAINER", "supabase_db_software-team-3")
assert re.fullmatch(r"supabase_db_[a-zA-Z0-9_-]+", container), "Use a local Supabase container"
docker = ["docker"]
if os.environ.get("DOCKER_CONTEXT"):
    docker += ["--context", os.environ["DOCKER_CONTEXT"]]
endpoint = subprocess.check_output(docker + ["context", "inspect", "--format", "{{.Endpoints.docker.Host}}"], text=True).strip()
assert endpoint.startswith(("unix://", "npipe://")), "The race test requires a local Docker socket"
args = docker + ["exec", "-i", container, "psql", "-X", "-U", "postgres", "-d", "postgres", "-Atq", "-v", "ON_ERROR_STOP=1"]


def sql(text, check=True):
    result = subprocess.run(args, input=text, text=True, capture_output=True, timeout=15)
    if check and result.returncode:
        raise AssertionError(result.stderr)
    return result


owner, buyer, post, interest = [str(uuid.uuid4()) for _ in range(4)]
blocker = selector = None


def claims(uid):
    value = json.dumps({"sub": uid, "role": "authenticated", "session_id": uid})
    return f"SELECT set_config('request.jwt.claims','{value}',false);"


try:
    # Root creates only this run's local fixtures. The competing writes below
    # run as authenticated students and exercise the real RLS and triggers.
    sql(f"INSERT INTO auth.users(id,email) VALUES('{owner}','local_race_{owner}@northeastern.edu'),('{buyer}','local_race_{buyer}@northeastern.edu'); "
        f"INSERT INTO private.verified_sessions(session_id,user_id,expires_at) VALUES('{owner}','{owner}',now()+interval '1 day'),('{buyer}','{buyer}',now()+interval '1 day'); "
        + claims(owner)
        + f"INSERT INTO public.moving_posts(id,owner_id,kind,title,description,category,area,rate,rate_type,moderation_state) VALUES('{post}','{owner}','offer','Local race fixture','Synthetic concurrency check.','Carrying & loading','Fenway',0,'free','approved'); "
        + claims(buyer)
        + f"INSERT INTO public.moving_interests(id,post_id,user_id,note) VALUES('{interest}','{post}','{buyer}','Local fixture interest');")
    blocker = subprocess.Popen(args, stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True, bufsize=1)
    blocker.stdin.write("BEGIN;\n" + claims(buyer)
                        + f"SET LOCAL ROLE authenticated; SELECT pg_advisory_xact_lock(hashtextextended('{post}',132));\n\\echo HUSKY_LOCKED\n")
    blocker.stdin.flush()
    while "HUSKY_LOCKED" not in blocker.stdout.readline():
        assert blocker.poll() is None, "The local fixture transaction exited early"

    selector = subprocess.Popen(args, stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True)
    selector.stdin.write(claims(owner)
                         + f"SET ROLE authenticated; INSERT INTO public.moving_assignments(post_id,owner_id,user_id) VALUES('{post}','{owner}','{buyer}');\n\\q\n")
    selector.stdin.flush()
    waiting = False
    for _ in range(50):
        waiting = int(sql("SELECT count(*) FROM pg_locks WHERE NOT granted AND locktype='advisory';").stdout.strip()) > 0
        if waiting:
            break
        time.sleep(0.05)
    assert waiting, "The owner statement must be waiting before interest changes"
    blocker.stdin.write(f"UPDATE public.moving_interests SET state='withdrawn' WHERE id='{interest}'; COMMIT;\n\\q\n")
    blocker.stdin.flush()
    blocker.wait(timeout=10)
    _, selection_error = selector.communicate(timeout=10)
    assert selector.returncode != 0 and "The post or interest changed" in selection_error, "A waiting selection must reject interest withdrawn before it acquired the lock"
    state = json.loads(sql(f"SELECT json_build_object('post',p.job_state,'interest',i.state,'assignments',(SELECT count(*) FROM public.moving_assignments WHERE post_id=p.id)) FROM public.moving_posts p JOIN public.moving_interests i ON i.post_id=p.id WHERE p.id='{post}';").stdout)
    assert state == {"post": "open", "interest": "withdrawn", "assignments": 0}, state
    print("PASS: a waiting selection cannot assign a helper who has withdrawn")
finally:
    for process in [blocker, selector]:
        if process and process.poll() is None:
            try:
                process.stdin.write("ROLLBACK;\n\\q\n")
                process.stdin.flush()
                process.wait(timeout=10)
            except (BrokenPipeError, subprocess.TimeoutExpired):
                process.kill()
                process.wait()
    sql(f"DELETE FROM private.verified_sessions WHERE user_id IN('{owner}','{buyer}'); DELETE FROM auth.users WHERE id IN('{owner}','{buyer}');", check=False)
