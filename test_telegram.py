"""Test Telegram notifications"""
from notifications import NotificationManager

nm = NotificationManager()

# Test with a real alert
success = nm.send_notification(
    movie_name="The Girlfriend",
    theatre_name="Cinepolis, BSR Mall",
    price=59.43,
    show_time="07:05 PM",
    booking_url="https://in.bookmyshow.com/cinemas/chennai/cinepolis-bsr-mall-omr-thoraipakkam/buytickets/CBMC/20251121"
)

if success:
    print("\nSUCCESS! Test notification sent to your Telegram!")
    print("Check your Telegram app for the alert.")
else:
    print("\nFailed to send notification. Check your .env file settings.")
