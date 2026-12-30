# syntax=docker/dockerfile:1
FROM eclipse-temurin:25-jre-jammy


RUN groupadd --system --gid 10001 app \
 && useradd --system --uid 10001 --gid app --no-create-home --shell /usr/sbin/nologin app

# OpenTelemetry Java agent (CYBER-632), same version and settings as backend/*/Dockerfile. Off by default:
# the prod overlay turns the traces on (OTEL_SDK_DISABLED, OTEL_EXPORTER_OTLP_ENDPOINT).
ADD --chmod=444 --checksum=sha256:da44154cea128257779c8a782b9651fd7c0c6aa177cd3810f9a867ac8509555d \
    https://repo1.maven.org/maven2/io/opentelemetry/javaagent/opentelemetry-javaagent/2.34.0/opentelemetry-javaagent-2.34.0.jar \
    /opt/opentelemetry-javaagent.jar

WORKDIR /app
ARG service
COPY --chown=app:app backend/${service}/target/*.jar app.jar

ENV OTEL_SERVICE_NAME=${service} \
    OTEL_SDK_DISABLED=true \
    OTEL_TRACES_EXPORTER=otlp \
    OTEL_EXPORTER_OTLP_PROTOCOL=http/protobuf \
    OTEL_METRICS_EXPORTER=none \
    OTEL_LOGS_EXPORTER=none

USER 10001:10001
ENTRYPOINT ["java", "-javaagent:/opt/opentelemetry-javaagent.jar", "-jar", "app.jar"]
