"""Mumbai monsoon storefront traffic for a small attendee laptop.

Set USERS and RATE on the container to control the baseline. Set
MONSOON_SURGE=1 to bias traffic toward dinner checkout journeys.
"""

import os
import random
from datetime import datetime

from faker import Faker
from locust import FastHttpUser, between, task


fake = Faker("en_IN")
PRODUCT_IDS = (
    "0PUK6V6EV0", "1YMWWN1N4O", "2ZYFJ3GM2N", "66VCHSJNUP",
    "6E92ZMYYFZ", "9SIQT8TOJO", "L9ECAV7KIM", "LS4PSXUNUM",
    "OLJCESPC7Z",
)
SURGE = os.getenv("MONSOON_SURGE", "0") == "1"


class MonsoonShopper(FastHttpUser):
    wait_time = between(1, 3) if SURGE else between(3, 8)

    def on_start(self):
        self.client.get("/")
        self.client.post("/setCurrency", {"currency_code": "INR"})

    @task(8)
    def browse(self):
        self.client.get("/product/" + random.choice(PRODUCT_IDS))

    @task(4)
    def cart(self):
        product = random.choice(PRODUCT_IDS)
        self.client.post("/cart", {"product_id": product, "quantity": random.randint(1, 3)})
        self.client.get("/cart")

    @task(3 if SURGE else 1)
    def dinner_checkout(self):
        self.client.post("/cart", {"product_id": random.choice(PRODUCT_IDS), "quantity": 1})
        self.client.post("/cart/checkout", {
            "email": fake.email(),
            "street_address": fake.street_address(),
            "zip_code": fake.postcode(),
            "city": "Mumbai",
            "state": "Maharashtra",
            "country": "India",
            "credit_card_number": "4111111111111111",
            "credit_card_expiration_month": 12,
            "credit_card_expiration_year": datetime.now().year + 2,
            "credit_card_cvv": "123",
        })
