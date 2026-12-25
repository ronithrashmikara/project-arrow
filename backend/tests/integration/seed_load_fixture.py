"""Seed the isolated Admin test database with 500 synthetic hotels."""

import os

import psycopg2


def main():
    name = os.environ.get("DB_NAME", "")
    if os.environ.get("ARROW_TEST_DATABASE") != "1" or not name.startswith("arrow_test_"):
        raise SystemExit("Use an isolated arrow_test_* database for synthetic load data.")

    with psycopg2.connect(
        host=os.environ.get("DB_HOST", "127.0.0.1"),
        port=os.environ.get("DB_PORT", "5432"),
        dbname=name,
        user=os.environ["DB_USER"],
        password=os.environ.get("DB_PASSWORD"),
    ) as connection:
        with connection.cursor() as cursor:
            cursor.execute("""
                INSERT INTO public.hotels (hotel_name, district)
                SELECT 'Synthetic Load Hotel ' || n, 'Galle'
                FROM generate_series(1, 500) AS n
                WHERE NOT EXISTS (
                    SELECT 1 FROM public.hotels WHERE hotel_name = 'Synthetic Load Hotel ' || n
                )
            """)
            cursor.execute("SELECT COUNT(*) FROM public.hotels WHERE hotel_name LIKE 'Synthetic Load Hotel %'")
            print(f"Synthetic hotels: {cursor.fetchone()[0]}")


if __name__ == "__main__":
    main()
