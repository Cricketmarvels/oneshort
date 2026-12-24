from fastapi import APIRouter

from app.api.dependencies import ContainerDep, UserDep
from app.common.response import ERROR_RESPONSES, Envelope, ok
from app.common.types import parse_object_id
from app.modules.profiles.schemas import ProfileOut
from app.modules.profiles.service import ProfileService

router = APIRouter(prefix="/profiles", tags=["Profiles"], responses=ERROR_RESPONSES)


@router.get(
    "/{user_id}",
    response_model=Envelope[ProfileOut],
    summary="A person's profile as player and captain (no contact details or location)",
)
async def get_profile(user_id: str, user: UserDep, c: ContainerDep) -> Envelope[ProfileOut]:
    return ok(await ProfileService(c).get(user, parse_object_id(user_id, field="Profile", not_found=True)))
