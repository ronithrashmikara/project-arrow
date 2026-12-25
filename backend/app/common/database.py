import os
import psycopg2
from dotenv import load_dotenv

from app.auth.identity import current_user_id

load_dotenv()

def get_connection():
    ssl_options = {}
    if os.getenv("DB_SSLMODE"):
        ssl_options["sslmode"] = os.environ["DB_SSLMODE"]
    if os.getenv("DB_SSLROOTCERT"):
        ssl_options["sslrootcert"] = os.environ["DB_SSLROOTCERT"]

    connection = psycopg2.connect(
        host=os.getenv("DB_HOST", "localhost"),
        port=os.getenv("DB_PORT", "5432"),
        database=os.getenv("DB_NAME"),
        user=os.getenv("DB_USER"),
        password=os.getenv("DB_PASSWORD"),
        connect_timeout=5,
        **ssl_options,
    )

    identity = current_user_id.get()
    if identity is not None:
        try:
            with connection.cursor() as cursor:
                cursor.execute("SELECT set_config('app.current_user_id', %s, TRUE)", (identity,))
        except Exception:
            connection.close()
            raise
    return connection
