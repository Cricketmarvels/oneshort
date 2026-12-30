from datetime import datetime
from typing import Annotated, Literal

from pydantic import AfterValidator, BaseModel, EmailStr, Field, model_validator

from app.common.enums import PlayingRole
from app.common.types import StrictModel
from app.common.validators import DateOfBirth, MobileNumber, Name, Otp, Password, ShortText, StrongPassword, Timezone
from app.modules.users.schemas import HomeAreaIn, UserOut

OtpPurpose = Literal["register", "login", "reset_password"]
OtpChannel = Literal["sms", "whatsapp"]


class RegisterIn(StrictModel):
    full_name: Name
    mobile_number: MobileNumber
    email: EmailStr
    city: ShortText | None = None
    timezone: Timezone = "Asia/Kolkata"
    password: Password | None = Field(default=None, description="Optional; enables email login")
    otp_channel: OtpChannel = Field(default="sms", description="Where to send the verification code")


def _unique_roles(v: list[PlayingRole]) -> list[PlayingRole]:
    if len(set(v)) != len(v):
        raise ValueError("each playing role at most once")
    return v


PlayingRoles = Annotated[list[PlayingRole], Field(min_length=1, max_length=4), AfterValidator(_unique_roles)]


class EmailRegisterIn(StrictModel):
    """Create an account with email + password (no OTP). The confirmation password is checked here and never
    stored; the password itself is stored only as an Argon2id hash."""

    full_name: Name
    date_of_birth: DateOfBirth
    email: EmailStr
    password: StrongPassword
    confirm_password: str | None = Field(default=None, max_length=128, description="Must equal password when sent")
    playing_roles: PlayingRoles
    play_as: Literal["player", "captain"] = Field(
        default="player", description="Captains get the team, match and challenge tools; players only the player side"
    )
    sport: Literal["cricket", "badminton", "pickleball"] = "cricket"
    city: ShortText | None = None
    timezone: Timezone = "Asia/Kolkata"
    home_area: HomeAreaIn | None = Field(default=None, description="Where the player plays (from place search)")

    @model_validator(mode="after")
    def _confirm(self) -> "EmailRegisterIn":
        if self.confirm_password is not None and self.confirm_password != self.password:
            raise ValueError("passwords don't match")
        return self


class GoogleSignInIn(StrictModel):
    id_token: str = Field(min_length=20, max_length=4096, description="Google ID token from the native Google SDK")


class EmailVerifyIn(StrictModel):
    code: Otp


class PhoneStartIn(StrictModel):
    mobile_number: MobileNumber


class PhoneConfirmIn(StrictModel):
    code: Otp


class PhoneCodeOut(BaseModel):
    sent: bool
    expires_in: int
    resend_after: int
    channel: Literal["whatsapp", "sms", "test"] = Field(description="How the code travelled; test = shown on screen")
    number_last4: str
    dev_otp: str | None = Field(default=None, description="Only on a test site with no real sender")


class PhoneMessageOut(BaseModel):
    """Confirm a number by sending us a WhatsApp message: open ``link`` and press send."""

    code: str = Field(description="Short code the message must contain, e.g. OS-4K7Q2M")
    link: str = Field(description="Opens WhatsApp with the message ready to send to OneShort's number")
    expires_in: int


class PhoneMessageStatusOut(BaseModel):
    state: Literal["none", "waiting", "confirmed", "taken", "expired"]
    number_last4: str | None = None


class SendOtpIn(StrictModel):
    mobile_number: MobileNumber
    purpose: OtpPurpose = "login"
    channel: OtpChannel = Field(default="sms", description="sms or whatsapp")


class AuthOptionsOut(BaseModel):
    sms_otp: bool = Field(description="A real SMS provider is configured (or the dev adapter is active)")
    whatsapp_otp: bool = Field(description="WhatsApp codes can be delivered (provider configured)")
    email_otp: bool = Field(default=False, description="Sign-up codes can be sent by email")
    google: bool = Field(default=False, description="Google sign-in is configured on the server")
    mobile_login: bool = Field(default=True, description="The login screen offers a code to the mobile number")
    password_signup: bool = Field(default=True, description="Create an account with email + password (no code)")
    email_test_mode: bool = Field(
        default=False,
        description="No email account is connected: codes are not delivered (shown only for test numbers)",
    )
    phone_confirm: Literal["whatsapp", "sms", "message", "test"] | None = Field(
        default=None,
        description="How a signed-in player can confirm a mobile number; message = they send us a WhatsApp "
        "message; null = not available yet",
    )
    whatsapp_simulator: bool = Field(
        default=False, description="Test mode: WhatsApp messages go to the in-app simulator"
    )
    beta_sport: str | None = Field(default=None, description="Set during a single-sport beta: the only sport offered")
    one_short: bool = Field(default=False, description='Find Player offers "One Short?" (preview and review)')
    one_short_dispatch: bool = Field(default=False, description='"One Short?" may send invitations')
    ready_to_play: bool = Field(default=False, description='"Ready to play?" availability card and captain list are on')
    tester_signup_prefix: str | None = Field(
        default=None, description="Test mode: sign up with a number starting with this; the code shows on screen"
    )


class OtpSentOut(BaseModel):
    sent: bool
    expires_in: int
    resend_after: int
    dev_otp: str | None = Field(
        default=None, description="Only present with the development OTP adapter (never in production)"
    )


class SignupProfileIn(StrictModel):
    """Sign-up details, sent WITH the code by the person holding the phone. Only used when the number has
    no verified account yet; an existing account is opened as-is."""

    full_name: Name
    email: EmailStr | None = None
    city: ShortText | None = None
    timezone: Timezone = "Asia/Kolkata"
    password: Password | None = None


class VerifyOtpIn(StrictModel):
    mobile_number: MobileNumber
    code: Otp
    purpose: Literal["register", "login"] = "login"
    profile: SignupProfileIn | None = Field(default=None, description="Sign-up details for a new account")


class EmailSignupStartIn(StrictModel):
    """Create-account form. The code goes to the email; the same details are sent again with the code."""

    full_name: Name
    email: EmailStr
    mobile_number: MobileNumber
    password: Password
    city: ShortText | None = None


class EmailSignupVerifyIn(EmailSignupStartIn):
    code: Otp


class EmailResetStartIn(StrictModel):
    email: EmailStr


class EmailResetVerifyIn(StrictModel):
    email: EmailStr
    code: Otp
    new_password: Password


class PasswordLoginIn(StrictModel):
    email: EmailStr
    password: str = Field(min_length=1, max_length=128)


class RefreshIn(StrictModel):
    refresh_token: str = Field(min_length=20, max_length=200)


class ChangePasswordIn(StrictModel):
    current_password: str = Field(min_length=1, max_length=128)
    new_password: Password


class ResetPasswordIn(StrictModel):
    mobile_number: MobileNumber
    code: Otp
    new_password: Password


class TokenOut(BaseModel):
    access_token: str
    refresh_token: str
    token_type: Literal["bearer"] = "bearer"  # noqa: S105 - token scheme name, not a secret
    expires_in: int
    user: UserOut
    is_new_user: bool = Field(default=False, description="True when this sign-in created the account: show onboarding")


class SessionOut(BaseModel):
    id: str = Field(description="Device session (refresh-token family) id")
    user_agent: str
    started_at: datetime
    last_used_at: datetime
    current: bool = Field(description="True for the session making this request")


class RegisterOut(BaseModel):
    user_id: str | None = Field(
        default=None, description="Deprecated, always null: the account is created when the code is verified"
    )
    otp: OtpSentOut
