from pydantic import BaseModel, Field


class MenuItemBase(BaseModel):
    title: str = Field(..., min_length=1, max_length=120, description="Title of the dish")
    desc: str = Field(..., max_length=500, description="Description of ingredients/flavor profile")
    price: str = Field(..., pattern=r"^₹\d{1,6}$", description="Price e.g. ₹340")
    category: str = Field(..., pattern=r"^[a-z]{1,30}$", description="Category: indian, chinese, western")
    img: str = Field(..., max_length=500, pattern=r"^(https://|/)", description="Image URL (https) or relative path")
    is_available: bool = Field(True, description="Item availability status")


class MenuItemCreate(MenuItemBase):
    pass


class MenuItemResponse(MenuItemBase):
    id: str
