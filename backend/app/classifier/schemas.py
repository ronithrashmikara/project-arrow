from datetime import date

from pydantic import BaseModel, ConfigDict, Field, model_validator


class ClassificationRequest(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True)

    description: str = Field(min_length=2, max_length=500)
    activity_unit: str = Field(min_length=1, max_length=50)
    reporting_date: date = Field(default_factory=date.today)


    # Upstream OCR review hint only; a caller cannot make a document verified.
    ocr_needs_review: bool = False


class ClassificationLine(ClassificationRequest):
    line_id: str = Field(min_length=1, max_length=100)


class ClassificationBatch(BaseModel):
    items: list[ClassificationLine] = Field(min_length=1, max_length=25)

    @model_validator(mode="after")
    def unique_line_ids(self):
        if len({item.line_id for item in self.items}) != len(self.items):
            raise ValueError("Each line_id must be unique within a batch.")
        return self
