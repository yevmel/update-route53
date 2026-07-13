## Update Route 53 hosted zones

Lambda that keeps DNS in sync with EC2 spot instances that get a new public IP
on every restart.

It listens for `EC2 Instance State-change Notification` events (via
EventBridge). When an instance moves to `pending` or `running`:

1. Looks up the instance's `Name` tag and public IP.
2. Finds the Route 53 hosted zone tagged `ec2` = `<instance Name>`.
3. Upserts every `A` record in that hosted zone to the instance's current
   public IP. (it's a naive approach, but it's enough for me at the moment)

### IAM

Required permissions:

- `AWSLambdaBasicExecutionRole` for CloudWatch Logs
- `route53:ListHostedZones` and `route53:ListTagsForResource`,
  `route53:ListResourceRecordSets` and `route53:ChangeResourceRecordSets`
- `ec2:DescribeInstances`

### Build & package

```shell
bun install
bun run build      # bundles src/index.js -> dist/index.js
bun run package     # zips dist/ -> dist.zip
```

### Deploy

Update existing(!) update-route53 lambda function:

```shell
bun run aws:update
```

### Environment variables

- `AWS_REGION` — region the Lambda operates in (defaults to `eu-west-1`)
- `SPOT_IMAGE_ID` — AMI to launch
- `SPOT_SUBNET_ID` — subnet to launch into

## EC2 test instance

Spins up a spot instance running nginx via `user-data.sh`. Remember to tag the 
target hosted zone with `ec2` = `spot-test` for the Lambda to pick it up.

```shell
aws ec2 run-instances \
    --image-id $SPOT_IMAGE_ID \
    --subnet-id $SPOT_SUBNET_ID \
    --instance-type t3.micro \
    --count 1 \
    --key-name default \
    --instance-market-options "MarketType=spot" \
    --tag-specifications "ResourceType=instance,Tags=[{ Key=Name, Value=spot-test }]" \
    --user-data file://user-data.sh
```
