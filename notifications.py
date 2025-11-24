"""
Notification module for sending alerts through various channels
"""
import smtplib
from email.mime.text import MIMEText
from email.mime.multipart import MIMEMultipart
from plyer import notification
import requests
from config import Config


class NotificationManager:
    """Manage different notification channels"""
    
    def __init__(self):
        self.config = Config()
    
    def send_notification(self, movie_name, theatre_name, price, show_time, booking_url):
        """Send notification through configured channels"""
        message = self._format_message(movie_name, theatre_name, price, show_time, booking_url)
        
        method = self.config.NOTIFICATION_METHOD.lower()
        
        try:
            if method == 'desktop' or method == 'all':
                self._send_desktop_notification(movie_name, message)
            
            if method == 'telegram' or method == 'all':
                self._send_telegram_notification(message)
            
            if method == 'pushbullet' or method == 'all':
                self._send_pushbullet_notification(movie_name, message)
            
            if method == 'email' or method == 'all':
                self._send_email_notification(movie_name, message, booking_url)
            
            return True
        except Exception as e:
            print(f"Error sending notification: {e}")
            return False
    
    def _format_message(self, movie_name, theatre_name, price, show_time, booking_url):
        """Format the notification message"""
        return (
            f"🎬 Cheap Tickets Available!\n\n"
            f"Movie: {movie_name}\n"
            f"Theatre: {theatre_name}\n"
            f"Price: ₹{price}\n"
            f"Show Time: {show_time}\n\n"
            f"Book now: {booking_url}"
        )
    
    def _send_desktop_notification(self, title, message):
        """Send desktop notification"""
        try:
            notification.notify(
                title=f"🎬 {title} - ₹60 Tickets Available!",
                message=message,
                app_name='BookMyShow Monitor',
                timeout=10
            )
            print("✓ Desktop notification sent")
        except Exception as e:
            print(f"Desktop notification failed: {e}")
    
    def _send_telegram_notification(self, message):
        """Send Telegram notification"""
        try:
            url = f"https://api.telegram.org/bot{self.config.TELEGRAM_BOT_TOKEN}/sendMessage"
            data = {
                "chat_id": self.config.TELEGRAM_CHAT_ID,
                "text": message,
                "parse_mode": "HTML"
            }
            import urllib3
            urllib3.disable_warnings(urllib3.exceptions.InsecureRequestWarning)
            response = requests.post(url, data=data, timeout=10, verify=False)
            if response.status_code == 200:
                print("Telegram notification sent successfully")
            else:
                print(f"Telegram notification failed: {response.text}")
        except Exception as e:
            print(f"Telegram notification failed: {e}")
    
    def _send_pushbullet_notification(self, title, message):
        """Send Pushbullet notification"""
        try:
            url = "https://api.pushbullet.com/v2/pushes"
            headers = {
                "Access-Token": self.config.PUSHBULLET_API_KEY,
                "Content-Type": "application/json"
            }
            data = {
                "type": "note",
                "title": f"🎬 {title} - Cheap Tickets!",
                "body": message
            }
            response = requests.post(url, json=data, headers=headers, timeout=10)
            if response.status_code == 200:
                print("✓ Pushbullet notification sent")
            else:
                print(f"Pushbullet notification failed: {response.text}")
        except Exception as e:
            print(f"Pushbullet notification failed: {e}")
    
    def _send_email_notification(self, subject, message, booking_url):
        """Send email notification"""
        try:
            msg = MIMEMultipart()
            msg['From'] = self.config.EMAIL_FROM
            msg['To'] = self.config.EMAIL_TO
            msg['Subject'] = f"🎬 {subject} - ₹60 Tickets Available!"
            
            # Create HTML body
            html_body = f"""
            <html>
                <body>
                    <h2>Cheap Movie Tickets Available!</h2>
                    <pre>{message}</pre>
                    <p><a href="{booking_url}" style="background-color: #e74c3c; color: white; padding: 10px 20px; text-decoration: none; border-radius: 5px;">Book Now</a></p>
                </body>
            </html>
            """
            
            msg.attach(MIMEText(html_body, 'html'))
            
            # Send email
            with smtplib.SMTP(self.config.SMTP_SERVER, self.config.SMTP_PORT) as server:
                server.starttls()
                server.login(self.config.EMAIL_FROM, self.config.EMAIL_PASSWORD)
                server.send_message(msg)
            
            print("✓ Email notification sent")
        except Exception as e:
            print(f"Email notification failed: {e}")


def test_notification():
    """Test notification system"""
    notifier = NotificationManager()
    notifier.send_notification(
        movie_name="Test Movie",
        theatre_name="Cinepolis: BSR Mall, OMR, Thoraipakkam",
        price=60,
        show_time="7:00 PM",
        booking_url="https://in.bookmyshow.com"
    )


if __name__ == "__main__":
    test_notification()
