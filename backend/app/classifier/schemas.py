from datetime import date

from pydantic import BaseModel, ConfigDict, Field


class ClassificationRequest(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True)

    description: str = Field(min_length=2, max_length=500)
    activity_unit: str = Field(min_length=1, max_length=50)
    reporting_date: date = Field(default_factory=date.today)
