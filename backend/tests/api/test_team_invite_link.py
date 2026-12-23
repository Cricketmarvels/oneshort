"""Team invite link: the captain shares one link, a player opens it and joins the team."""

import httpx

from tests.conftest import make_team, register

API = "/api/v1"


async def test_team_invite_link_join_and_turn_off(client: httpx.AsyncClient) -> None:
    cap = await register(client, "Link Captain")
    tid = await make_team(client, cap, name="Link Lions")
    player = await register(client, "Link Player")
    other = await register(client, "Link Outsider")

    # only the team's captain or co-captain gets the link; asking twice returns the same one
    assert (await client.post(f"{API}/teams/{tid}/invite-link", headers=player.h)).status_code == 403
    r = await client.post(f"{API}/teams/{tid}/invite-link", headers=cap.h)
    assert r.status_code == 200, r.text
    link = r.json()["data"]
    assert link["url"].endswith(f"/t/{link['code']}") and link["joined"] == 0
    assert (await client.post(f"{API}/teams/{tid}/invite-link", headers=cap.h)).json()["data"]["code"] == link["code"]

    # anyone with the link sees the team, with no private details
    pv = await client.get(f"{API}/team-links/{link['code']}")
    assert pv.status_code == 200
    d = pv.json()["data"]
    assert d["state"] == "open" and d["team_name"] == "Link Lions" and d["captain_name"] == "Link Captain"
    assert not ({"email", "mobile_number", "captain_id"} & set(d))
    assert (await client.get(f"{API}/team-links/nosuchcode99")).status_code == 404

    # joining needs an account; then the player is an active member and the captain is told
    assert (await client.post(f"{API}/team-links/{link['code']}/join")).status_code == 401
    j = await client.post(f"{API}/team-links/{link['code']}/join", headers=player.h)
    assert j.status_code == 200, j.text
    assert j.json()["data"] == {"status": "joined", "team_id": tid, "team_name": "Link Lions"}
    members = (await client.get(f"{API}/teams/{tid}/members", headers=cap.h)).json()["data"]
    assert any(m["user"]["id"] == player.id and m["status"] == "active" for m in members)
    notes = (await client.get(f"{API}/notifications", headers=cap.h)).json()["data"]
    assert any("Link Player joined Link Lions" in n["title"] for n in notes)
    # a second tap changes nothing; the captain opening their own link is already in
    assert (await client.post(f"{API}/team-links/{link['code']}/join", headers=player.h)).json()["data"][
        "status"
    ] == "already_member"
    assert (await client.post(f"{API}/team-links/{link['code']}/join", headers=cap.h)).json()["data"][
        "status"
    ] == "already_member"
    assert (await client.post(f"{API}/teams/{tid}/invite-link", headers=cap.h)).json()["data"]["joined"] == 1

    # turned off: the old link stops working, a new one has a new code
    assert (await client.delete(f"{API}/teams/{tid}/invite-link", headers=player.h)).status_code == 403
    assert (await client.delete(f"{API}/teams/{tid}/invite-link", headers=cap.h)).status_code == 204
    assert (await client.get(f"{API}/team-links/{link['code']}")).json()["data"]["state"] == "closed"
    blocked = await client.post(f"{API}/team-links/{link['code']}/join", headers=other.h)
    assert blocked.status_code in (409, 422) and blocked.json()["error"]["code"] == "TEAM_LINK_CLOSED"
    fresh = (await client.post(f"{API}/teams/{tid}/invite-link", headers=cap.h)).json()["data"]
    assert fresh["code"] != link["code"]
    assert (await client.post(f"{API}/team-links/{fresh['code']}/join", headers=other.h)).json()["data"][
        "status"
    ] == "joined"
