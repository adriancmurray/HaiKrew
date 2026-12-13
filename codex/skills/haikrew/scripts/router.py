#!/usr/bin/env python3
"""Route native Codex agent launches without changing task content."""
import argparse
import hashlib
import json
import os
from pathlib import Path
import re
import sys
from jev_decider import decide

COMMON_EFFORTS = {"low", "medium", "high", "xhigh", "max", "ultra"}
MODEL_EFFORTS = {
    "gpt-6.3-astra": COMMON_EFFORTS | {"persistent"},
    **dict.fromkeys(("gpt-6.2-sol", "gpt-6.2-astra", "gpt-6.1-terra",
                     "gpt-6.1-sol", "gpt-6-astra", "gpt-6-sol"), COMMON_EFFORTS),
    **dict.fromkeys(("gpt-6-luna", "gpt-5.6-luna"), COMMON_EFFORTS - {"ultra"}),
}
MODELS = set(MODEL_EFFORTS)
EFFORTS = set().union(*MODEL_EFFORTS.values())
DEFAULT_CONFIG = Path(__file__).resolve().parent.parent / "config" / "routing.json"
SENSITIVE = re.compile(r"\b(security|auth(?:entication|orization)?|oauth2?|oidc|pkce|jwt|tls|iam|migrat(?:ion|ions|e|ing)|concurren\w*|deploy(?:ment|ments|ing|ed)?|production|credentials?|permissions?|data loss|race condition|cryptograph\w*)\b", re.I)
BOUNDED = re.compile(r"^\s*(research|scout|docs|documentation|read.only|lookup|look up|read (?:the )?docs)\b", re.I)
MODE = re.compile(r"(?:^|\s)mode=(thrifty|thrify|standard)(?=\s|$)", re.I)
JOB = re.compile(r"(?:^|\s)job=([a-z-]+)(?:\s|$)", re.I)


def task_route(text):
    if SENSITIVE.search(text):
        return "sensitive"
    first_line = text.splitlines()[0] if text.splitlines() else ""
    tag = JOB.search(first_line)
    if tag and tag.group(1).lower() in {"visual", "screenshot", "computer-use"}:
        return "visual"
    if tag:
        return "bounded" if tag.group(1).lower() in {"research", "scout", "docs", "documentation", "lookup"} else "routine"
    return "bounded" if BOUNDED.search(text) else "routine"


def deny(reason):
    return {"hookSpecificOutput": {"hookEventName": "PreToolUse", "permissionDecision": "deny", "permissionDecisionReason": reason}}


def validate_choice(choice):
    if not isinstance(choice, dict) or set(choice) != {"model", "reasoning_effort"}:
        raise ValueError("each route requires only model and reasoning_effort")
    model, effort = choice["model"], choice["reasoning_effort"]
    if not isinstance(model, str) or model not in MODELS:
        raise ValueError("unsupported model")
    if not isinstance(effort, str) or effort not in MODEL_EFFORTS[model]:
        raise ValueError("unsupported model effort")


def load_settings(path):
    with open(path, encoding="utf-8") as stream:
        policy = json.load(stream)
    if not isinstance(policy, dict) or set(policy) - {"version", "routes", "decider", "mode"} or not {"version", "routes"} <= set(policy) or type(policy["version"]) is not int or policy["version"] != 1:
        raise ValueError("unsupported routing policy")
    if policy.get("mode", "standard") not in ("standard", "thrifty"):
        raise ValueError("unsupported routing mode")
    routes = policy["routes"]
    if not isinstance(routes, dict) or set(routes) - {"visual"} != {"bounded", "routine", "sensitive"}:
        raise ValueError("routing policy requires bounded, routine and sensitive routes")
    for choice in routes.values():
        validate_choice(choice)
    return policy


def load_policy(path):
    return load_settings(path)["routes"]


def recognized(name):
    # Native spelling and the documented collaboration namespace only.
    return isinstance(name, str) and name in {"spawn_agent", "Agent", "collaboration.spawn_agent", "collaboration::spawn_agent"}


def route(event, config=DEFAULT_CONFIG):
    if not isinstance(event, dict):
        return deny("HaiKrew: hook input must be an object"), "deny"
    if not recognized(event.get("tool_name")):
        return {}, "unrelated"
    try:
        if event.get("hook_event_name") != "PreToolUse":
            raise ValueError("recognized launch requires PreToolUse")
        args = event.get("tool_input")
        if not isinstance(args, dict):
            raise ValueError("tool_input must be an object")
        policy = load_settings(config)
        routes = policy["routes"]
        decider_info = {}
        fork = args.get("fork_turns")
        if fork not in {None, "none", "all"}:
            raise ValueError("unsupported fork_turns")
        model = args.get("model")
        if model is not None and (not isinstance(model, str) or not model or model not in MODELS):
            raise ValueError("unsupported explicit model")
        effort = args.get("reasoning_effort")
        if effort is not None and (not isinstance(effort, str) or effort not in EFFORTS):
            raise ValueError("unsupported explicit reasoning_effort")
        if fork == "all":
            if model is not None or effort is not None:
                raise ValueError("fork_turns all cannot override model or reasoning_effort")
            return {}, "inherited"
        updated = dict(args)
        if model is not None:
            picked, reason = {"model": model, "reasoning_effort": effort or "medium"}, "explicit"
        else:
            text_parts = [args.get(key, "") for key in ("message", "prompt", "description", "task")]
            if any(not isinstance(text, str) for text in text_parts):
                raise ValueError("task text must be a string")
            text = "\n".join(text_parts)
            first_line = text.partition("\n")[0]
            mode_tag = MODE.search(first_line) if first_line.startswith("HAIKREW ") else None
            mode = mode_tag.group(1).lower() if mode_tag else policy.get("mode", "standard")
            reason = task_route(text)
            if reason == "visual" and reason not in routes:
                reason = "routine"
            validate_choice({**routes[reason], **({"reasoning_effort": effort} if effort is not None else {})})
            if reason not in {"sensitive", "visual"}:
                tier, decider_info = decide(text, policy.get("decider", {}))
                if tier is not None and effort is not None:
                    try:
                        validate_choice({**routes[tier], "reasoning_effort": effort})
                    except ValueError:
                        tier = None
                        decider_info["status"] = "incompatible_effort"
                if tier is not None:
                    reason = "jev_" + tier
                else:
                    tier = reason
            else:
                tier = reason
            if mode in ("thrifty", "thrify") and tier in ("bounded", "routine") and effort is None:
                picked = {**routes["bounded"], "reasoning_effort": "low"}
                reason = "thrifty_" + reason
            else:
                picked = dict(routes[tier])
            if effort is not None:
                picked["reasoning_effort"] = effort
        validate_choice(picked)
        updated["model"] = picked["model"]
        if effort is not None or model is None:
            updated["reasoning_effort"] = picked["reasoning_effort"]
        updated["fork_turns"] = "none"
        output = {"hookEventName": "PreToolUse", "permissionDecision": "allow", "updatedInput": updated}
        if decider_info:
            output["permissionDecisionReason"] = json.dumps({"haikrew_decider": decider_info}, sort_keys=True)
        return {"hookSpecificOutput": output}, reason
    except (ValueError, TypeError, OSError) as exc:
        # Never echo exception data, paths, task text, or configuration contents.
        return deny("HaiKrew: invalid agent launch or routing policy"), "deny"


def receipt(path, event, result, reason):
    output = result.get("hookSpecificOutput", {})
    args = output.get("updatedInput", {})
    record = {"route": reason, "decision": output.get("permissionDecision", "unchanged"), "model": args.get("model"), "reasoning_effort": args.get("reasoning_effort")}
    if output.get("permissionDecisionReason", "").startswith('{"haikrew_decider":'):
        record["decider"] = json.loads(output["permissionDecisionReason"])["haikrew_decider"]
    for key in ("session_id", "tool_use_id"):
        value = event.get(key) if isinstance(event, dict) else None
        if isinstance(value, str):
            record[key + "_sha256"] = hashlib.sha256(value.encode()).hexdigest()
    fd = os.open(path, os.O_WRONLY | os.O_CREAT | os.O_APPEND | getattr(os, "O_NOFOLLOW", 0), 0o600)
    try:
        os.fchmod(fd, 0o600)
        os.write(fd, (json.dumps(record, sort_keys=True) + "\n").encode())
    finally:
        os.close(fd)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--config", type=Path, default=DEFAULT_CONFIG)
    parser.add_argument("--log", type=Path)
    options = parser.parse_args()
    event = None
    try:
        event = json.load(sys.stdin)
        result, reason = route(event, options.config)
    except (ValueError, TypeError):
        result, reason = deny("HaiKrew: malformed hook JSON"), "deny"
    if options.log is not None:
        try:
            receipt(options.log, event, result, reason)
        except OSError:
            result = deny("HaiKrew: unable to write routing receipt")
    json.dump(result, sys.stdout)
    sys.stdout.write("\n")
    return 0


if __name__ == "__main__":
    sys.exit(main())
